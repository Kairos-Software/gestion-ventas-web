import re
from datetime import date, timedelta
from decimal import Decimal

from django.db import models
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from productos.models import Producto, Proveedor, Moneda, CondicionPago, CombinacionVariante, AlicuotaIVA


# ══════════════════════════════════════════════════════════════════
#  CHOICES
# ══════════════════════════════════════════════════════════════════

class EstadoCompra(models.TextChoices):
    BORRADOR   = 'borrador',   'Borrador'
    CONFIRMADA = 'confirmada', 'Confirmada'
    ANULADA    = 'anulada',    'Anulada'


class MedioPagoCompra(models.TextChoices):
    """
    CREDITO ('crédito con tarjeta'), CHEQUE y CUENTA_CORRIENTE no
    impactan caja al confirmar la compra: generan una Deuda con
    cuotas (ver caja.models.Deuda) que se van confirmando y
    debitando una por una. El resto de los medios sigue impactando
    caja grande de inmediato, como siempre.

    CUENTA_CORRIENTE es para una compra que queda a deber directo con
    el proveedor, SIN pasar por una tarjeta de crédito propia (ej:
    "pedimos mercadería y la pagamos después") — no tiene una cuenta
    real asociada (no sale plata de ningún lado todavía), genera una
    Deuda tipo `otro` en vez de `compra_credito`, y sus cuotas se
    pagan después con cualquier cuenta real o cheque desde Créditos y
    préstamos, igual que cualquier otra deuda tipo "Otra deuda".
    """
    EFECTIVO         = 'efectivo',         'Efectivo'
    TRANSFERENCIA    = 'transferencia',    'Transferencia'
    DEBITO           = 'debito',           'Débito'
    QR               = 'qr',               'QR'
    CREDITO          = 'credito',          'Crédito (tarjeta)'
    CHEQUE           = 'cheque',           'Cheque'
    CUENTA_CORRIENTE = 'cuenta_corriente', 'A pagar después (cuenta corriente)'


class TipoDocumentoCompra(models.TextChoices):
    """
    Qué tipo de comprobante entregó el proveedor por esta compra. Es
    un dato comercial/informativo — compras nunca emite comprobantes
    propios (a diferencia de Ventas/ARCA), pero solo una Factura real
    puede traer IVA discriminado: por eso `Compra.alicuota_iva` e
    `iva_incluido` solo tienen efecto cuando tipo_documento=FACTURA
    (ver Compra.calcular_total() y _costo_para_lote()).
    """
    FACTURA     = 'factura',     'Factura'
    PRESUPUESTO = 'presupuesto', 'Presupuesto'
    REMITO      = 'remito',      'Remito'


# ══════════════════════════════════════════════════════════════════
#  HELPERS INTERNOS
# ══════════════════════════════════════════════════════════════════

def _grossear_con_iva(monto, alicuota_iva):
    """monto NETO (sin IVA) → monto con el IVA de `alicuota_iva` sumado.

    Quantiza a 4 decimales (no 2): el resultado es un costo UNITARIO
    (ver _costo_para_lote), que ahora se guarda con esa precisión."""
    if not alicuota_iva or monto is None:
        return monto
    alicuota = Decimal(alicuota_iva)
    if alicuota == 0:
        return monto
    return (monto * (Decimal('1') + alicuota / Decimal('100'))).quantize(Decimal('0.0001'))


def _netear_iva(monto, alicuota_iva):
    """monto CON IVA → monto sin IVA (neto), según `alicuota_iva`.

    Quantiza a 4 decimales — mismo motivo que _grossear_con_iva."""
    if not alicuota_iva or monto is None:
        return monto
    alicuota = Decimal(alicuota_iva)
    if alicuota == 0:
        return monto
    return (monto / (Decimal('1') + alicuota / Decimal('100'))).quantize(Decimal('0.0001'))


def empresa_recupera_iva():
    """
    True si la empresa es Responsable Inscripto: recupera el IVA de sus
    compras como crédito fiscal, así que su costo real es el NETO. Si no
    (Monotributo/Exento/Consumidor Final), el costo real es el BRUTO.

    La pantalla de compra lo necesita para precargar el costo en la misma
    base en que se va a interpretar (ver compras/js/costo_iva.js).
    """
    from core.models import DatosEmpresa, CondicionIVA
    return DatosEmpresa.get_solo().condicion_iva == CondicionIVA.RESPONSABLE_INSCRIPTO


def _costo_para_lote(item):
    """
    Costo real del ítem para trazabilidad de margen/valorización
    (lo que termina en LoteCompra.costo_unitario, y de ahí en
    Producto.costo_actual — ver _costo_efectivo()).

    Si la compra no es una Factura con alícuota cargada, se usa el
    costo tal cual se tipeó (comportamiento de siempre, sin cambios).

    Si es Factura con alícuota: se derivan el costo BRUTO (con IVA,
    lo que realmente se paga) y el NETO (sin IVA) del ítem, y manda
    uno u otro según si la empresa recupera el IVA de sus compras
    como crédito fiscal:
      - Responsable Inscripto → NETO (el IVA no es un costo real,
        se recupera; el margen/precio automático no debe cargarlo).
      - Monotributista/Exento/Consumidor Final → BRUTO (no lo
        recupera, el IVA es un costo real más).
    """
    compra = item.compra
    if compra.tipo_documento != TipoDocumentoCompra.FACTURA or not compra.alicuota_iva:
        return item.costo_unitario

    recupera_iva = empresa_recupera_iva()

    if compra.iva_incluido:
        bruto = item.costo_unitario
        neto  = _netear_iva(item.costo_unitario, compra.alicuota_iva)
    else:
        neto  = item.costo_unitario
        bruto = _grossear_con_iva(item.costo_unitario, compra.alicuota_iva)

    return neto if recupera_iva else bruto


def _sumar_stock_item(item):
    """
    Suma el stock correspondiente a un ítem al confirmar una compra.

    - Si el producto gestiona variantes Y el ítem tiene una combinación
      asignada: suma en CombinacionVariante y sincroniza el total del producto.
    - Si el producto gestiona variantes pero el ítem NO tiene combinación
      (caso raro / migración): suma directamente en Producto.stock_actual.
    - Si el producto no gestiona variantes: suma en Producto.stock_actual.

    Relee la fila que va a modificar con select_for_update() antes de
    sumar: el `producto`/`combinacion` del ítem puede venir de una
    lectura anterior a tomar el lock, y si dos compras confirman el
    mismo producto a la vez, ambas partirían del mismo stock_actual
    "viejo" y una de las dos sumas se perdería.
    """
    from core.models import permite_venta_sin_stock
    producto = item.producto
    if producto is None or not producto.gestiona_stock:
        return
    permitir_negativo = permite_venta_sin_stock()

    if producto.gestiona_variantes and item.combinacion is not None:
        combinacion = CombinacionVariante.objects.select_for_update().get(pk=item.combinacion_id)
        nuevo_stock = combinacion.stock_actual + item.cantidad
        if nuevo_stock < 0 and not permitir_negativo:
            raise ValueError(f'Stock resultaría negativo para combinación {combinacion.descripcion_legible()}: {nuevo_stock}')
        combinacion.stock_actual = nuevo_stock
        combinacion.save(update_fields=['stock_actual'])
        producto.sincronizar_stock_desde_combinaciones()
    else:
        producto = Producto.objects.select_for_update().get(pk=producto.pk)
        nuevo_stock = producto.stock_actual + item.cantidad
        if nuevo_stock < 0 and not permitir_negativo:
            raise ValueError(f'Stock resultaría negativo para producto {producto.nombre}: {nuevo_stock}')
        producto.stock_actual = nuevo_stock
        producto.save(update_fields=['stock_actual'])


def _restar_stock_item(item):
    """
    Resta el stock correspondiente a un ítem al anular/eliminar una compra.
    Misma lógica de despacho y misma protección con select_for_update()
    que _sumar_stock_item.
    """
    from core.models import permite_venta_sin_stock
    producto = item.producto
    if producto is None or not producto.gestiona_stock:
        return
    permitir_negativo = permite_venta_sin_stock()

    if producto.gestiona_variantes and item.combinacion is not None:
        combinacion = CombinacionVariante.objects.select_for_update().get(pk=item.combinacion_id)
        nuevo_stock = combinacion.stock_actual - item.cantidad
        if nuevo_stock < 0 and not permitir_negativo:
            raise ValueError(f'Stock resultaría negativo para combinación {combinacion.descripcion_legible()}: {nuevo_stock}')
        combinacion.stock_actual = nuevo_stock
        combinacion.save(update_fields=['stock_actual'])
        producto.sincronizar_stock_desde_combinaciones()
    else:
        producto = Producto.objects.select_for_update().get(pk=producto.pk)
        nuevo_stock = producto.stock_actual - item.cantidad
        if nuevo_stock < 0 and not permitir_negativo:
            raise ValueError(f'Stock resultaría negativo para producto {producto.nombre}: {nuevo_stock}')
        producto.stock_actual = nuevo_stock
        producto.save(update_fields=['stock_actual'])


def _resolver_pagos_compra(compra, pagos):
    """
    Valida y resuelve la cuenta real de cada línea de pago de una
    compra. Devuelve una lista de dicts [{'medio', 'monto', 'cuenta',
    'cuotas', 'interes_pct', 'fecha_inicio_debito', 'modo_cuotas'}]
    lista para crear PagoCompra (los últimos 4 campos son None salvo
    medio=CREDITO, CHEQUE o CUENTA_CORRIENTE, que comparten el mismo
    plan de cuotas), o None si `pagos` es None (no se tocan los pagos
    existentes).

    Para medio=CHEQUE esto no pide ningún cheque concreto todavía — nace
    siempre en modo_cuotas=LIBRE (una deuda de cheques no tiene cronograma
    mensual, se cubre con los cheques que hagan falta, del monto que sea).
    El/los cheques reales se cargan después, uno por uno, desde el detalle
    de la Deuda en Créditos y préstamos (ver `_crear_deudas_desde_pagos` y
    `caja.models.CuotaDeuda.confirmar_con_cheque`). medio=CUENTA_CORRIENTE
    tampoco pide cuenta: no hay ninguna real involucrada, la línea
    queda sin `cuenta` (None).

    Usado por Compra.confirmar() y Compra.editar_completa() — misma
    validación en los dos lugares donde se puede confirmar una compra.
    """
    if pagos is None:
        return None

    from caja.models import CuentaCaja, TipoCaja, cuenta_chequera_valida, ModoCuotas
    labels_medio = dict(MedioPagoCompra.choices)

    pagos_resueltos = []
    for p in pagos:
        monto = p.get('monto')
        medio = p.get('medio', MedioPagoCompra.EFECTIVO)
        if medio not in MedioPagoCompra.values:
            raise ValueError(f'Medio de pago inválido: {medio}')
        if not monto or float(monto) <= 0:
            continue

        es_credito = medio == MedioPagoCompra.CREDITO
        usa_plan_cuotas = medio in (
            MedioPagoCompra.CREDITO, MedioPagoCompra.CHEQUE, MedioPagoCompra.CUENTA_CORRIENTE,
        )

        if medio == MedioPagoCompra.CHEQUE:
            # La chequera de la que van a salir los cheques de esta deuda
            # — al revés que en el alta manual desde Cheques, acá se
            # elige la cuenta primero (como cualquier otra línea de pago).
            cuenta = cuenta_chequera_valida(p.get('cuenta_pk'))
            if not cuenta:
                raise ValueError('Elegí la cuenta bancaria (chequera) desde la que se van a emitir los cheques.')
        elif medio == MedioPagoCompra.CUENTA_CORRIENTE:
            # Queda a deber directo con el proveedor: no hay ninguna
            # cuenta real involucrada todavía (ver Deuda tipo `otro`).
            cuenta = None
        else:
            # La compra en sí siempre está en pesos, pero se puede pagar
            # con una cuenta en cualquier moneda (transferencia/efectivo/
            # tarjeta en dólares, etc.) — ver cotización más abajo.
            cuenta = CuentaCaja.objects.filter(
                pk=p.get('cuenta_pk'), caja=TipoCaja.GRANDE, activa=True,
                es_credito=es_credito,
            ).first()
            if not cuenta:
                raise ValueError(
                    f'Elegí una cuenta válida para el pago con '
                    f'{labels_medio.get(medio, medio)}.'
                )

        cotizacion = None
        if cuenta and cuenta.moneda != Moneda.ARS:
            try:
                cotizacion = Decimal(str(p.get('cotizacion')))
                if cotizacion <= 0:
                    raise ValueError
            except Exception:
                raise ValueError(
                    f'Ingresá la cotización usada para el pago en {cuenta.get_moneda_display()}.'
                )

        cuotas = interes_pct = fecha_inicio_debito = None
        modo_cuotas = None
        if usa_plan_cuotas:
            modo_cuotas = p.get('modo_cuotas') or ModoCuotas.FIJAS
            if modo_cuotas not in ModoCuotas.values:
                raise ValueError(f'Modo de cuotas inválido: {modo_cuotas}')
            try:
                interes_pct = Decimal(str(p.get('interes_pct', 0) or 0))
            except Exception:
                raise ValueError('Porcentaje de interés inválido.')
            if interes_pct < 0:
                raise ValueError('El porcentaje de interés no puede ser negativo.')
            if medio == MedioPagoCompra.CHEQUE and modo_cuotas != ModoCuotas.LIBRE:
                # Un cheque no tiene cronograma mensual: se cubre con los
                # cheques que hagan falta, del monto que sea, a medida que
                # se emiten — ver Deuda.crear_con_cuotas (mismo chequeo).
                raise ValueError(
                    'Una compra pagada con cheque no tiene un plan de cuotas fijo — se cubre '
                    'con los cheques que hagan falta, del monto que sea.'
                )
            if modo_cuotas == ModoCuotas.LIBRE:
                # Cuotas libres: no hay plan ni fecha de inicio que pedir
                # — la deuda nace sin CuotaDeuda, se va pagando después
                # con "Registrar abono" desde Deudas.
                cuotas = None
                fecha_inicio_debito = None
            else:
                try:
                    cuotas = int(p.get('cuotas', 0))
                except (TypeError, ValueError):
                    cuotas = 0
                if cuotas < 1:
                    raise ValueError('Indicá la cantidad de cuotas.')
                fecha_inicio_raw = p.get('fecha_inicio_debito')
                if not fecha_inicio_raw:
                    raise ValueError('Indicá la fecha de inicio del plan de cuotas.')
                try:
                    fecha_inicio_debito = date.fromisoformat(str(fecha_inicio_raw))
                except ValueError:
                    raise ValueError('Fecha de inicio inválida.')

        pagos_resueltos.append({
            'medio': medio, 'monto': monto, 'cuenta': cuenta, 'cotizacion': cotizacion,
            'cuotas': cuotas, 'interes_pct': interes_pct,
            'fecha_inicio_debito': fecha_inicio_debito, 'modo_cuotas': modo_cuotas,
        })

    return pagos_resueltos


def _guardar_pagos_compra(compra, pagos_resueltos):
    """
    Reemplaza las líneas de pago de una compra con las ya resueltas.
    Devuelve la lista de PagoCompra creados (mismo orden que
    pagos_resueltos) para poder linkear Deuda a la línea de crédito.
    """
    if pagos_resueltos is None:
        return None
    compra.pagos.all().delete()
    creados = []
    for p in pagos_resueltos:
        creados.append(PagoCompra.objects.create(
            compra     = compra,
            medio      = p['medio'],
            monto      = p['monto'],
            cuenta     = p['cuenta'],
            cotizacion = p['cotizacion'],
        ))
    return creados


def _crear_deudas_desde_pagos(compra, pagos_resueltos, pagos_creados):
    """
    Para cada línea de pago con medio=CREDITO, CHEQUE o
    CUENTA_CORRIENTE, crea la Deuda con su plan de cuotas (fijas o
    libres) vinculada a esa línea. Se llama después de
    _guardar_pagos_compra(), que ya devolvió los PagoCompra reales.

    CHEQUE se comporta exactamente igual que CREDITO: acá solo se
    arma el PLAN (cuotas + interés opcional) — no se emite ningún
    cheque todavía. Cada cuota nace PENDIENTE, lista para cargarle el
    cheque real después desde el detalle de esta Deuda en Créditos y
    préstamos (mismo botón "Pagar con cheque" que ya usan las cuotas
    de una deuda de crédito/préstamo pagadas con cheque — ver
    caja.models.CuotaDeuda.confirmar_con_cheque).

    CUENTA_CORRIENTE crea una Deuda tipo `otro` en vez de
    `compra_credito`: no hay tarjeta ni cuenta involucrada (por eso no
    se le pasa `cuenta_tarjeta` ni se usa `p['cuenta'].moneda` — va
    siempre en pesos, igual que la compra), y no genera ningún
    movimiento de caja al crearse (ver sincronizar_movimiento_deuda_tarjeta,
    que no hace nada para tipo != compra_credito). Sus cuotas se pagan
    con cualquier cuenta real o cheque desde Créditos y préstamos.
    """
    if not pagos_resueltos:
        return

    from caja.models import Deuda, TipoDeuda

    for p, pago_obj in zip(pagos_resueltos, pagos_creados):
        if p['medio'] == MedioPagoCompra.CREDITO:
            Deuda.crear_con_cuotas(
                tipo=TipoDeuda.COMPRA_CREDITO,
                pago_compra=pago_obj,
                cuenta_tarjeta=p['cuenta'],
                monto_original=p['monto'],
                porcentaje_interes=p['interes_pct'],
                cantidad_cuotas=p['cuotas'],
                fecha_inicio=p['fecha_inicio_debito'] or compra.fecha,
                modo_cuotas=p['modo_cuotas'],
                moneda=p['cuenta'].moneda,
                descripcion=f'Compra {compra.numero}',
                numero_comprobante=compra.numero_comprobante,
                creado_por=compra.creado_por,
            )
        elif p['medio'] == MedioPagoCompra.CHEQUE:
            Deuda.crear_con_cuotas(
                tipo=TipoDeuda.CHEQUE,
                pago_compra=pago_obj,
                monto_original=p['monto'],
                porcentaje_interes=p['interes_pct'],
                cantidad_cuotas=p['cuotas'],
                fecha_inicio=p['fecha_inicio_debito'] or compra.fecha,
                modo_cuotas=p['modo_cuotas'],
                moneda=p['cuenta'].moneda,
                descripcion=f'Compra {compra.numero}',
                numero_comprobante=compra.numero_comprobante,
                creado_por=compra.creado_por,
            )
        elif p['medio'] == MedioPagoCompra.CUENTA_CORRIENTE:
            Deuda.crear_con_cuotas(
                tipo=TipoDeuda.OTRO,
                pago_compra=pago_obj,
                monto_original=p['monto'],
                porcentaje_interes=p['interes_pct'],
                cantidad_cuotas=p['cuotas'],
                fecha_inicio=p['fecha_inicio_debito'] or compra.fecha,
                modo_cuotas=p['modo_cuotas'],
                moneda=Moneda.ARS,
                descripcion=f'Compra {compra.numero}',
                numero_comprobante=compra.numero_comprobante,
                creado_por=compra.creado_por,
            )


def _anular_deudas_de_compra(compra):
    """
    Elimina las Deudas activas vinculadas a las líneas de crédito o de
    cheque de esta compra. Deuda.anular() ya bloquea si hay cuotas
    confirmadas, o (para tipo=CHEQUE) si hay un cheque pendiente o cobrado
    sin resolver — el ValueError se propaga tal cual, mismo criterio que
    el resto de las validaciones de este archivo (fail fast, antes de
    tocar stock). Una vez que anular() confirma que no hay nada real
    pagado ni en trámite, se borra la Deuda del todo (Deuda.delete() ya
    limpia sus propios movimientos y cheques) en vez de dejarla ANULADA
    para siempre sin ninguna compra real detrás.
    """
    from caja.models import Deuda, EstadoDeuda
    for deuda in Deuda.objects.filter(pago_compra__compra=compra, estado=EstadoDeuda.ACTIVA):
        deuda.anular()
        deuda.delete(_permitir_con_origen=True)


def _crear_lote_desde_item(item, fecha_compra):
    """
    Crea un lote de compra a partir de un ítem de compra.
    Valida que si el producto es perecedero, tenga fecha de vencimiento.
    """
    if item.producto is None:
        return

    # Validar fecha de vencimiento para productos perecederos
    if item.producto.es_perecedero and not item.fecha_vencimiento:
        raise ValueError(
            f'El producto "{item.producto.nombre}" es perecedero. '
            f'Debe especificar una fecha de vencimiento.'
        )

    LoteCompra.objects.create(
        item_compra=item,
        producto=item.producto,
        combinacion=item.combinacion,
        cantidad_inicial=item.cantidad,
        cantidad_actual=item.cantidad,
        costo_unitario=_costo_para_lote(item),
        fecha_vencimiento=item.fecha_vencimiento,
        fecha_compra=fecha_compra,
    )


def _actualizar_precios_automaticos(compra):
    """
    Recalcula costo_actual/precio_venta (si corresponde) de cada producto
    afectado por esta compra, a partir del lote activo más reciente. Se
    llama después de que los lotes ya reflejan el estado nuevo (creados,
    desactivados o reactivados) — ver Producto.actualizar_costo_y_precio().
    """
    productos_afectados = {item.producto for item in compra.items.all() if item.producto_id}
    for producto in productos_afectados:
        producto.actualizar_costo_y_precio()


# ══════════════════════════════════════════════════════════════════
#  COMPRA  (cabecera)
# ══════════════════════════════════════════════════════════════════

class Compra(models.Model):
    """
    Cabecera de una orden de compra.
    Cada ítem tiene su propio proveedor, por eso el proveedor
    vive en ItemCompra, no aquí.

    Flujo de estados:
        BORRADOR ──confirmar──→ CONFIRMADA  (suma stock)
        CONFIRMADA ──anular───→ ANULADA     (revierte stock)
        ANULADA ──reactivar───→ BORRADOR    (sin tocar stock)
        BORRADOR ──confirmar──→ CONFIRMADA  (re-confirma)

    Eliminar:
        CONFIRMADA → revierte stock + borra
        ANULADA    → borra directo (stock ya fue revertido al anular)
    """

    numero     = models.CharField(max_length=20, unique=True, blank=True,
                     help_text='Se genera automáticamente: CMP-00001')
    fecha      = models.DateField()
    estado     = models.CharField(max_length=20, choices=EstadoCompra.choices,
                     default=EstadoCompra.BORRADOR)

    # — Medio de pago (principal — el detalle real vive en PagoCompra) —
    medio_pago = models.CharField(
        'Medio de pago',
        max_length=20,
        choices=MedioPagoCompra.choices,
        default=MedioPagoCompra.EFECTIVO,
        blank=True,
    )

    # — Totales (calculados al confirmar) —
    total      = models.DecimalField(max_digits=14, decimal_places=2, default=0)

    # — N° de factura/remito real del proveedor (uno por compra, además
    #   del `numero` interno que genera el sistema). Sin importar el
    #   medio de pago: si la compra termina generando una Deuda (crédito)
    #   o un Cheque, este valor se propaga para poder buscarlos por acá. —
    numero_comprobante = models.CharField('N° de comprobante', max_length=100, blank=True)

    # — Tipo de documento del proveedor + IVA —
    # alicuota_iva e iva_incluido solo tienen efecto real si
    # tipo_documento=FACTURA (un Presupuesto o Remito no discrimina IVA).
    # Ver calcular_total() (arma el total con IVA sumado si iva_incluido=
    # False) y _costo_para_lote() (decide si el costo real del producto
    # descuenta o no ese IVA, según la condición de IVA de la empresa).
    tipo_documento = models.CharField('Tipo de documento', max_length=20,
                       choices=TipoDocumentoCompra.choices,
                       default=TipoDocumentoCompra.FACTURA, blank=True)
    alicuota_iva = models.CharField('Alícuota IVA', max_length=5,
                       choices=AlicuotaIVA.choices, blank=True,
                       help_text='Alícuota discriminada en la Factura del proveedor.')
    iva_incluido = models.BooleanField('El total ya incluye IVA', default=True,
                       help_text='Si lo destildás, lo cargado en cada ítem es el costo SIN IVA '
                                  '(como el neto de una Factura A) y el sistema le suma el IVA '
                                  'de la alícuota elegida para calcular el total real a pagar.')

    # — Notas —
    notas      = models.TextField(blank=True)

    # — Carga inicial de stock (herramienta "Factura inicial") —
    # Una compra que SÍ mueve stock y crea lotes, pero NO genera ningún
    # movimiento de caja ni deuda (se confirma con pagos=None). No aparece
    # en el historial de Compras ni en Estadísticas — vive en su propio
    # historial (ver compras/views_factura_inicial.py).
    es_carga_inicial = models.BooleanField('Carga inicial de stock', default=False)
    # Datos del comprobante "simulado" para poder reimprimir el PDF idéntico
    # (emisor inventado, tipo/letra, receptor, y el snapshot del payload).
    factura_inicial_datos = models.JSONField(null=True, blank=True)

    # — Auditoría —
    creado_por         = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                             null=True, blank=True, related_name='compras_creadas')
    fecha_alta         = models.DateTimeField(auto_now_add=True)
    fecha_modificacion = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name        = 'Compra'
        verbose_name_plural = 'Compras'
        ordering            = ['-fecha', '-fecha_alta']

    def __str__(self):
        return self.numero or f'Compra #{self.pk}'

    def save(self, *args, **kwargs):
        if not self.numero:
            self.numero = (_generar_numero_factura_inicial() if self.es_carga_inicial
                           else _generar_numero_compra())
        super().save(*args, **kwargs)

    # ── override delete() ────────────────────────────────────────
    def delete(self, *args, **kwargs):
        """
        Elimina la compra:
        - Si estaba CONFIRMADA: revierte el stock de cada ítem antes de borrar,
          respetando variantes si corresponde.
        - Si el producto fue eliminado (producto=None): se omite silenciosamente.
        - Si estaba ANULADA: borra directo (stock ya fue revertido al anular).
        """
        with transaction.atomic():
            # select_for_update(): si dos requests intentan eliminar la
            # misma compra a la vez, el segundo espera acá; si el
            # primero ya la borró, esta fila ya no existe y no hay nada
            # más que hacer (evita revertir el stock dos veces).
            try:
                estado_actual = Compra.objects.select_for_update().get(pk=self.pk).estado
            except Compra.DoesNotExist:
                return
            # Falla rápido: bloquea el borrado si hay cuotas ya confirmadas.
            _anular_deudas_de_compra(self)
            productos_afectados = {item.producto for item in self.items.all() if item.producto_id}
            if estado_actual == EstadoCompra.CONFIRMADA:
                for item in self.items.select_related('producto', 'combinacion'):
                    _restar_stock_item(item)
            # Borrar el movimiento de caja asociado (si lo hay). OJO: NO usar
            # sincronizar_movimiento_compra acá — esa función decide si recrea
            # el movimiento mirando self.estado, que en este punto sigue siendo
            # CONFIRMADA (delete() nunca lo cambia), así que lo recrearía justo
            # antes de que la Compra desaparezca. Como MovimientoCaja no tiene
            # una FK real hacia Compra (se vincula por origen_app/origen_id),
            # el cascade del delete no lo alcanza y queda huérfano para siempre.
            from caja.models import _borrar_movimiento_origen, OrigenMovimiento
            _borrar_movimiento_origen('compras', OrigenMovimiento.COMPRA, self.pk)
            super().delete(*args, **kwargs)
            # Los lotes se borraron en cascada: recalcular ya sin ellos.
            for producto in productos_afectados:
                producto.actualizar_costo_y_precio()

    # ── Métodos de negocio ───────────────────────────────────────

    def _total_desde_items(self):
        """
        Total real a pagar a partir de los ítems actuales (no guarda).
        Si es una Factura con alícuota cargada y los costos se
        tipearon SIN IVA (iva_incluido=False), le suma el IVA por
        encima de la suma de los ítems — igual que una Factura A:
        neto de productos + línea de IVA aparte = total facturado.
        """
        subtotal = sum(item.subtotal for item in self.items.all())
        if self.tipo_documento == TipoDocumentoCompra.FACTURA and self.alicuota_iva and not self.iva_incluido:
            return _grossear_con_iva(subtotal, self.alicuota_iva)
        return subtotal

    def calcular_total(self):
        """Recalcula y guarda el total sumando todos los ítems (ver _total_desde_items)."""
        self.total = self._total_desde_items()
        self.save(update_fields=['total'])

    @property
    def neto(self):
        """Total sin IVA. None si no es Factura o no tiene alícuota cargada.

        `_netear_iva` ahora quantiza a 4 decimales (la comparten los costos
        UNITARIOS de compras/models.py) — acá se vuelve a redondear a 2
        porque esto es un TOTAL, no un costo por unidad."""
        if self.tipo_documento != TipoDocumentoCompra.FACTURA or not self.alicuota_iva:
            return None
        return _netear_iva(self.total, self.alicuota_iva).quantize(Decimal('0.01'))

    @property
    def monto_iva(self):
        """Monto de IVA discriminado del total. None si no aplica."""
        neto = self.neto
        if neto is None:
            return None
        return (self.total - neto).quantize(Decimal('0.01'))

    @transaction.atomic
    def confirmar(self, medio_pago=None, pagos=None):
        """
        Confirma la compra: suma stock (respetando variantes),
        crea lotes para trazabilidad de costos y vencimientos,
        y pasa a CONFIRMADA. Solo disponible desde BORRADOR.

        pagos: lista de dicts [{'medio': 'efectivo', 'monto': 3000},
               {'medio': 'transferencia', 'monto': 999.97, 'cuenta_pk': 5}, ...]
               Si se pasa, reemplaza cualquier PagoCompra previo.

               Todas las líneas (incluida efectivo) necesitan una
               cuenta real, activa, sin crédito y en la moneda de la
               compra — acá no hay turno que la resuelva más tarde
               como en Ventas, compras siempre impactó caja grande
               al confirmar.
        """
        # select_for_update(): ver el comentario equivalente en
        # Venta.confirmar() — protege contra doble clic/doble llamada
        # sin depender de que el caller ya haya bloqueado la fila.
        if Compra.objects.select_for_update().get(pk=self.pk).estado != EstadoCompra.BORRADOR:
            raise ValueError('Solo se pueden confirmar compras en estado Borrador.')

        # Resolver la cuenta real de cada línea de pago ANTES de tocar
        # stock/estado: si alguna es inválida, falla rápido.
        pagos_resueltos = _resolver_pagos_compra(self, pagos)

        for item in self.items.select_related('producto', 'combinacion'):
            _sumar_stock_item(item)
            # Crear lote para trazabilidad
            _crear_lote_desde_item(item, self.fecha)

        self.calcular_total()
        self.estado = EstadoCompra.CONFIRMADA
        if medio_pago is not None:
            self.medio_pago = medio_pago
        self.save(update_fields=['estado', 'total', 'medio_pago'])

        pagos_creados = _guardar_pagos_compra(self, pagos_resueltos)
        _crear_deudas_desde_pagos(self, pagos_resueltos, pagos_creados)

        # Sincronizar movimiento de caja grande
        from caja.models import sincronizar_movimiento_compra
        sincronizar_movimiento_compra(self)

        # Recalcular costo_actual/precio_venta automático de los productos
        _actualizar_precios_automaticos(self)

        # Si algún lote recién creado ya vence dentro de la ventana de
        # aviso configurada, avisar al toque en vez de esperar a la
        # corrida diaria de correr_asistencia. En segundo plano (recién
        # después de que este método —@transaction.atomic— confirme) para
        # no colgar la confirmación de la compra esperando el SMTP, y
        # para que el hilo vea los lotes ya guardados en la base.
        from asistencia.services.eventos import notificar_lotes_si_proximos, enviar_en_background
        enviar_en_background(notificar_lotes_si_proximos, self)

    @transaction.atomic
    def anular(self):
        """
        Anula la compra y revierte el stock si estaba CONFIRMADA,
        respetando variantes. Desactiva los lotes asociados.
        Solo disponible desde CONFIRMADA.
        Si el producto fue eliminado (producto=None): se omite silenciosamente.
        """
        estado_actual = Compra.objects.select_for_update().get(pk=self.pk).estado
        if estado_actual == EstadoCompra.ANULADA:
            raise ValueError('La compra ya está anulada.')
        if estado_actual == EstadoCompra.BORRADOR:
            raise ValueError('Las compras en borrador no se anulan — simplemente no se confirman.')

        # Falla rápido: si alguna cuota de una deuda por crédito o de cheque
        # ya fue confirmada, no se puede anular la compra sin antes resolver
        # esa deuda.
        _anular_deudas_de_compra(self)

        for item in self.items.select_related('producto', 'combinacion'):
            _restar_stock_item(item)
            # Desactivar lotes asociados a este ítem
            item.lotes.update(activo=False)

        self.estado = EstadoCompra.ANULADA
        self.save(update_fields=['estado'])

        # Sincronizar movimiento de caja grande
        from caja.models import sincronizar_movimiento_compra
        sincronizar_movimiento_compra(self)

        # Los lotes de esta compra ya no están activos: recalcular con el
        # lote anterior que haya quedado activo (o volver a costo_actual=None).
        _actualizar_precios_automaticos(self)

    @transaction.atomic
    def reactivar(self):
        """
        Reactiva una compra ANULADA devolviéndola a BORRADOR.
        No toca el stock (fue revertido al anular).
        Reactiva los lotes asociados.
        Desde BORRADOR se puede editar y volver a confirmar.
        """
        if Compra.objects.select_for_update().get(pk=self.pk).estado != EstadoCompra.ANULADA:
            raise ValueError('Solo se pueden reactivar compras anuladas.')

        # Reactivar lotes asociados
        for item in self.items.all():
            item.lotes.update(activo=True)

        _actualizar_precios_automaticos(self)

        self.estado = EstadoCompra.BORRADOR
        # fecha_modificacion queda actualizada aunque no cambie nada más —
        # sirve para medir después cuánto lleva abandonada si nadie termina
        # de editarla (ver descartar_borradores_vencidos).
        self.save(update_fields=['estado', 'fecha_modificacion'])

    def _es_reactivada(self):
        """
        True si este BORRADOR viene de reactivar() una compra ANULADA real
        (con ItemCompra/LoteCompra históricos detrás), no de un borrador
        nuevo genuino. A diferencia de Venta, Compra no trackea
        fecha_anulacion — se infiere por si tiene algún lote real asociado
        (los lotes solo se crean al confirmar(), y reactivar() no los
        borra, solo los reactiva).
        """
        from .models import LoteCompra
        return LoteCompra.objects.filter(item_compra__compra=self).exists()

    @transaction.atomic
    def descartar_edicion(self):
        """
        Descarta un borrador desde "Cancelar" (carrito o detalle). Si
        `_es_reactivada()` — viene de reactivar() una compra ANULADA real —
        no se borra, vuelve a ANULADA tal cual estaba (con los lotes
        desactivados otra vez). Si no, es un borrador nuevo genuino y se
        borra directo.
        """
        if Compra.objects.select_for_update().get(pk=self.pk).estado != EstadoCompra.BORRADOR:
            raise ValueError('Solo se pueden descartar borradores.')

        if self._es_reactivada():
            for item in self.items.all():
                item.lotes.update(activo=False)
            self.estado = EstadoCompra.ANULADA
            self.save(update_fields=['estado'])
            return False  # no se borró, se revirtió
        else:
            self.delete()
            return True  # se borró de verdad

    @transaction.atomic
    def editar_completa(self, fecha, notas, items_data, medio_pago=None, pagos=None):
        """
        Edita una compra ANULADA: reemplaza todos sus ítems y la re-confirma.

        Flujo:
          1. Valida que esté ANULADA (el stock ya fue revertido al anular).
          2. Borra los ítems viejos (y sus lotes asociados en cascada).
          3. Crea los ítems nuevos.
          4. Resuelve las cuentas de pago (ver Compra.confirmar), ya
             con la moneda de los ítems nuevos.
          5. Suma el stock de los nuevos ítems (respetando variantes).
          6. Crea lotes para los nuevos ítems.
          7. Recalcula el total.
          8. Pasa a CONFIRMADA.

        items_data: lista de dicts con claves:
            producto (instancia Producto),
            proveedor (instancia|None),
            combinacion (instancia CombinacionVariante|None),
            cantidad, costo_unitario, moneda, descuento_pct,
            condicion_pago, referencia, notas, fecha_vencimiento
        """
        if self.estado != EstadoCompra.ANULADA:
            raise ValueError('Solo se pueden editar compras que estén anuladas.')

        if not items_data:
            raise ValueError('La compra debe tener al menos un ítem.')

        # — Reemplazar ítems (los lotes se borran en cascada) —
        # Productos que tenían ítem antes de editar: si el nuevo carrito ya
        # no los incluye, su costo_actual también debe recalcularse (el
        # lote que tenían se borró en cascada).
        productos_afectados = {item.producto for item in self.items.all() if item.producto_id}
        self.items.all().delete()

        for d in items_data:
            ItemCompra.objects.create(
                compra         = self,
                producto       = d['producto'],
                proveedor      = d.get('proveedor'),
                combinacion    = d.get('combinacion'),
                cantidad       = d['cantidad'],
                costo_unitario = d['costo_unitario'],
                moneda         = d.get('moneda', 'ARS'),
                descuento_pct  = d.get('descuento_pct', 0),
                lista_descuento_nombre = d.get('lista_descuento_nombre', ''),
                condicion_pago = d.get('condicion_pago', 'contado'),
                referencia     = d.get('referencia', ''),
                notas          = d.get('notas', ''),
                fecha_vencimiento = d.get('fecha_vencimiento'),
            )

        # Resolver cuentas de pago con la moneda de los ítems ya nuevos
        pagos_resueltos = _resolver_pagos_compra(self, pagos)

        # — Actualizar cabecera —
        self.fecha = fecha
        self.notas = notas
        if medio_pago is not None:
            self.medio_pago = medio_pago
        self.save(update_fields=['fecha', 'notas', 'medio_pago'])

        # — Sumar stock de los nuevos ítems y crear lotes —
        for item in self.items.select_related('producto', 'combinacion'):
            _sumar_stock_item(item)
            _crear_lote_desde_item(item, self.fecha)

        # — Recalcular total y confirmar —
        self.total  = self._total_desde_items()
        self.estado = EstadoCompra.CONFIRMADA
        self.save(update_fields=['total', 'estado'])

        pagos_creados = _guardar_pagos_compra(self, pagos_resueltos)
        _crear_deudas_desde_pagos(self, pagos_resueltos, pagos_creados)

        # Sincronizar movimiento de caja grande
        from caja.models import sincronizar_movimiento_compra
        sincronizar_movimiento_compra(self)

        # Recalcular costo_actual/precio_venta de los productos del carrito
        # nuevo, más los que salieron del carrito en esta edición.
        productos_afectados |= {item.producto for item in self.items.all() if item.producto_id}
        for producto in productos_afectados:
            producto.actualizar_costo_y_precio()

    @transaction.atomic
    def editar_cabecera(self, fecha, notas, numero_comprobante=None,
                         tipo_documento=None, alicuota_iva=None, iva_incluido=None):
        """
        Edita fecha, notas, N° de comprobante y tipo de documento/IVA.
        Solo disponible en BORRADOR. Los parámetros opcionales usan
        `None` como "no tocar" (mismo criterio que numero_comprobante) —
        '' es un valor real (limpiar la alícuota, por ejemplo).
        """
        if self.estado != EstadoCompra.BORRADOR:
            raise ValueError('Solo se pueden editar compras en estado Borrador.')

        self.fecha = fecha
        self.notas = notas
        update_fields = ['fecha', 'notas']
        if numero_comprobante is not None:
            self.numero_comprobante = numero_comprobante
            update_fields.append('numero_comprobante')
        if tipo_documento is not None:
            self.tipo_documento = tipo_documento
            update_fields.append('tipo_documento')
        if alicuota_iva is not None:
            self.alicuota_iva = alicuota_iva
            update_fields.append('alicuota_iva')
        if iva_incluido is not None:
            self.iva_incluido = iva_incluido
            update_fields.append('iva_incluido')
        self.save(update_fields=update_fields)


# ══════════════════════════════════════════════════════════════════
#  ÍTEM DE COMPRA  (línea del carrito)
# ══════════════════════════════════════════════════════════════════

class ItemCompra(models.Model):
    """
    Una línea dentro de una Compra.
    Cada ítem tiene su propio proveedor y condiciones comerciales.

    Variantes genéricas:
        Si el producto tiene gestiona_variantes=True, el campo `combinacion`
        apunta al CombinacionVariante específico. El stock se suma/resta en esa
        combinación y el total del producto se sincroniza automáticamente.
        Si el producto no gestiona variantes, `combinacion` queda en None.

    Snapshots: producto_nombre, producto_codigo, proveedor_nombre y
    combinacion_descripcion se autocompletan al crear el ítem y nunca se modifican.
    Sirven para mostrar el historial aunque el producto, proveedor o combinación
    hayan sido eliminados posteriormente.
    """

    compra    = models.ForeignKey(Compra, on_delete=models.CASCADE, related_name='items')

    producto  = models.ForeignKey(
                    Producto, on_delete=models.SET_NULL,
                    null=True, blank=True,
                    related_name='items_compra')

    proveedor = models.ForeignKey(
                    Proveedor, on_delete=models.SET_NULL,
                    null=True, blank=True,
                    related_name='items_compra')

    # ── Variante genérica (opcional) ─────────────────────────────
    # Solo se completa cuando Producto.gestiona_variantes = True.
    # SET_NULL para conservar el ítem histórico si se elimina la combinación.
    combinacion = models.ForeignKey(
                    CombinacionVariante, on_delete=models.SET_NULL,
                    null=True, blank=True,
                    related_name='items_compra',
                    verbose_name='Combinación de variantes')

    # ── campos snapshot ──────────────────────────────────────────
    producto_nombre  = models.CharField(max_length=255, blank=True,
                           help_text='Snapshot del nombre del producto al momento de la compra.')
    producto_codigo  = models.CharField(max_length=50, blank=True,
                           help_text='Snapshot del código del producto al momento de la compra.')
    proveedor_nombre = models.CharField(max_length=200, blank=True,
                           help_text='Snapshot del nombre del proveedor al momento de la compra.')
    combinacion_descripcion = models.CharField(max_length=300, blank=True,
                           help_text='Snapshot de la descripción de la combinación al momento de la compra.')

    # — Cantidades y costos —
    cantidad        = models.DecimalField(max_digits=12, decimal_places=3)
    costo_unitario  = models.DecimalField('Costo unitario', max_digits=14, decimal_places=4)
    moneda          = models.CharField(max_length=5, choices=Moneda.choices, default=Moneda.ARS)

    # — Descuento opcional —
    descuento_pct   = models.DecimalField('Descuento (%)', max_digits=5, decimal_places=2, default=0)
    lista_descuento_nombre = models.CharField(
        'Lista de descuento aplicada', max_length=100, blank=True,
        help_text='Nombre de la lista si el % vino de ahí (ver ListaDescuento); '
                   'vacío si se escribió el % a mano.',
    )

    # — Condición de pago del ítem —
    condicion_pago  = models.CharField(max_length=20, choices=CondicionPago.choices,
                          default=CondicionPago.CONTADO, blank=True)

    # — Número de remito / factura del proveedor (opcional) —
    referencia      = models.CharField('Remito / Nº Factura', max_length=100, blank=True)

    # — Notas de línea —
    notas           = models.CharField(max_length=300, blank=True)

    # — Fecha de vencimiento (para productos perecederos) —
    fecha_vencimiento = models.DateField(
        'Fecha de vencimiento',
        null=True,
        blank=True,
        help_text='Requerido para productos perecederos.'
    )

    class Meta:
        verbose_name        = 'Ítem de compra'
        verbose_name_plural = 'Ítems de compra'
        ordering            = ['id']

    def __str__(self):
        nombre = self.producto_nombre or (str(self.producto) if self.producto else '(producto eliminado)')
        combinacion = f' [{self.combinacion_descripcion}]' if self.combinacion_descripcion else ''
        return f'{nombre}{combinacion} x{self.cantidad}'

    def save(self, *args, **kwargs):
        """
        Solo al crear: captura snapshots de producto, proveedor y combinación.
        En ediciones posteriores los snapshots NO se tocan.
        """
        if not self.pk:
            if self.producto and not self.producto_nombre:
                self.producto_nombre = self.producto.nombre or ''
                self.producto_codigo = self.producto.codigo or ''
            if self.proveedor and not self.proveedor_nombre:
                self.proveedor_nombre = self.proveedor.nombre or ''
            if self.combinacion and not self.combinacion_descripcion:
                self.combinacion_descripcion = self.combinacion.descripcion_legible() or ''
        super().save(*args, **kwargs)

    @property
    def subtotal(self):
        """Subtotal aplicando descuento."""
        base = self.cantidad * self.costo_unitario
        if self.descuento_pct:
            base = base * (1 - self.descuento_pct / 100)
        return round(base, 2)

    @property
    def nombre_producto_display(self):
        """Devuelve el nombre del producto usando snapshot si fue eliminado."""
        if self.producto:
            return str(self.producto)
        if self.producto_nombre:
            codigo = f'[{self.producto_codigo}] ' if self.producto_codigo else ''
            return f'{codigo}{self.producto_nombre} (eliminado)'
        return '(producto eliminado)'

    @property
    def nombre_proveedor_display(self):
        """Devuelve el nombre del proveedor usando snapshot si fue eliminado."""
        if self.proveedor:
            return str(self.proveedor)
        if self.proveedor_nombre:
            return f'{self.proveedor_nombre} (eliminado)'
        return '(sin proveedor)'

    @property
    def nombre_combinacion_display(self):
        """Devuelve la descripción de la combinación usando snapshot si fue eliminado."""
        if self.combinacion:
            return self.combinacion.descripcion_legible()
        if self.combinacion_descripcion:
            return f'{self.combinacion_descripcion} (eliminado)'
        return ''


# ══════════════════════════════════════════════════════════════════
#  DOCUMENTOS / ADJUNTOS DE COMPRA
# ══════════════════════════════════════════════════════════════════

import logging as _logging
import os as _os

from django.db.models.signals import post_delete as _post_delete
from django.dispatch import receiver as _receiver

_log = _logging.getLogger(__name__)

DOC_EXTENSIONES_IMAGEN = ('.jpg', '.jpeg', '.png', '.webp', '.gif')
DOC_EXTENSIONES = DOC_EXTENSIONES_IMAGEN + ('.pdf',)
DOC_TAMANO_MAX = 10 * 1024 * 1024
# Las fotos de comprobantes se achican al subirlas (mismo mecanismo que
# las de producto) pero con más resolución: un ticket térmico es largo y
# de letra chica, y tiene que seguir leyéndose. 2400 px de lado queda en
# ~300-700 KB en vez de los 3-8 MB de una foto de celular.
DOC_IMAGEN_LADO_MAX = 2400
DOC_IMAGEN_CALIDAD = 85

# Tipo de adjunto que corresponde, por defecto, al comprobante de la
# compra (Compra.tipo_documento). Un presupuesto no es factura ni remito.
TIPO_DOC_POR_COMPROBANTE = {'factura': 'factura', 'remito': 'remito', 'presupuesto': 'otro'}


def _compra_doc_path(instance, filename):
    """
    Ruta: compras/<numero_compra>/<filename>
    Ej:   compras/CMP-00001/factura.pdf
    """
    numero = instance.compra.numero or f'tmp-{instance.compra.pk}'
    nombre_limpio = _os.path.basename(filename)
    return f'compras/{numero}/{nombre_limpio}'


class CompraDocumento(models.Model):
    """
    Archivo adjunto a una compra (imagen de factura, remito en PDF, etc.).
    Se almacena en media/compras/<numero_compra>/.
    """

    TIPOS = [
        ('factura',  'Factura'),
        ('remito',   'Remito'),
        ('recibo',   'Recibo'),
        ('otro',     'Otro'),
    ]

    compra      = models.ForeignKey(Compra, on_delete=models.CASCADE,
                      related_name='documentos')
    archivo     = models.FileField(upload_to=_compra_doc_path)
    tipo        = models.CharField(max_length=20, choices=TIPOS, default='otro')
    descripcion = models.CharField(max_length=200, blank=True)
    subido_el   = models.DateTimeField(auto_now_add=True)
    subido_por  = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                      null=True, blank=True, related_name='+')

    class Meta:
        verbose_name        = 'Documento de compra'
        verbose_name_plural = 'Documentos de compra'
        ordering            = ['subido_el']

    def __str__(self):
        return f'{self.compra.numero} — {self.get_tipo_display()} — {_os.path.basename(self.archivo.name)}'

    @property
    def nombre_archivo(self):
        return _os.path.basename(self.archivo.name) if self.archivo else ''

    @property
    def es_imagen(self):
        ext = _os.path.splitext(self.archivo.name)[1].lower() if self.archivo else ''
        return ext in ('.jpg', '.jpeg', '.png', '.webp', '.gif')

    @property
    def es_pdf(self):
        ext = _os.path.splitext(self.archivo.name)[1].lower() if self.archivo else ''
        return ext == '.pdf'

    @classmethod
    def crear_desde_subida(cls, *, compra, archivo, tipo='otro', descripcion='', usuario=None):
        """
        Único punto de entrada para adjuntar un archivo a una compra (Nueva
        compra, Historial y Detalle usan el mismo endpoint). Lanza
        ValueError con un mensaje para el usuario si el archivo no sirve.

        - Fotos: se validan abriéndolas de verdad y se achican/recomprimen
          (una extensión .jpg no alcanza para saber que es una imagen).
        - PDF: se exige la firma %PDF- al principio del archivo.
        """
        if tipo not in dict(cls.TIPOS):
            raise ValueError('Tipo de documento inválido.')
        nombre = _os.path.basename(archivo.name or '')
        ext = _os.path.splitext(nombre)[1].lower()
        if ext not in DOC_EXTENSIONES:
            raise ValueError(f'«{nombre}» no se puede adjuntar: tiene que ser una foto (JPG, PNG, WEBP o GIF) o un PDF.')
        if archivo.size > DOC_TAMANO_MAX:
            raise ValueError(f'«{nombre}» pesa más de 10 MB.')

        if ext == '.pdf':
            archivo.seek(0)
            cabecera = archivo.read(1024)
            archivo.seek(0)
            if b'%PDF-' not in cabecera:
                raise ValueError(f'«{nombre}» no es un PDF válido.')
        else:
            from PIL import Image
            from productos.utils_imagenes import comprimir_imagen_subida
            try:
                archivo = comprimir_imagen_subida(
                    archivo, lado_maximo=DOC_IMAGEN_LADO_MAX, calidad=DOC_IMAGEN_CALIDAD)
            except (OSError, SyntaxError, ValueError, Image.DecompressionBombError):
                raise ValueError(f'«{nombre}» no se pudo abrir como imagen. Probá sacar la foto de nuevo.')

        return cls.objects.create(
            compra=compra,
            archivo=archivo,
            tipo=tipo,
            descripcion=(descripcion or '').strip()[:200],
            subido_por=usuario,
        )

    def a_dict(self):
        return {
            'pk':          self.pk,
            'nombre':      self.nombre_archivo,
            'url':         self.archivo.url if self.archivo else '',
            'tipo':        self.tipo,
            'tipo_label':  self.get_tipo_display(),
            'descripcion': self.descripcion,
            'es_imagen':   self.es_imagen,
            'es_pdf':      self.es_pdf,
            'subido_el':   timezone.localtime(self.subido_el).strftime('%d/%m/%Y %H:%M'),
        }


@_receiver(_post_delete, sender=CompraDocumento)
def _borrar_archivo_de_documento(sender, instance, **kwargs):
    """
    Borra el archivo del disco cuando se borra el CompraDocumento, también
    cuando cae en cascada al eliminar la compra entera (antes quedaba
    huérfano en media/compras/ para siempre). Recién al confirmar la
    transacción: si algo la revierte, el registro vuelve y el archivo
    tiene que seguir estando.
    """
    nombre = instance.archivo.name if instance.archivo else ''
    if not nombre:
        return
    storage = instance.archivo.storage

    def _borrar():
        try:
            storage.delete(nombre)
        except OSError:
            _log.warning('No se pudo borrar el adjunto de compra %s del disco', nombre, exc_info=True)

    transaction.on_commit(_borrar)


# ══════════════════════════════════════════════════════════════════
#  PAGO DE COMPRA — soporta pago dividido (ej: mitad efectivo, mitad
#  transferencia). Mismo patrón que ventas.PagoVenta.
# ══════════════════════════════════════════════════════════════════

class PagoCompra(models.Model):
    """
    Una línea de pago de una compra. Una compra puede tener varias
    líneas (pago dividido entre distintos medios). La suma en pesos
    de todas las líneas (ver monto_ars) debe igualar compra.total al
    confirmar — la compra en sí siempre está expresada en pesos.

    A diferencia de Ventas, acá no hay turno/caja diaria de por
    medio: TODA línea (incluido efectivo) impacta caja grande al
    confirmar, en su cuenta real — Compras siempre lo hizo así, esto
    solo agrega DE QUÉ cuenta sale la plata en vez de asumir Efectivo.
    Por eso, a diferencia de Ventas, acá SÍ se puede pagar en efectivo
    en otra moneda (no depende de un cierre de caja diaria en pesos).

    `cuenta`: para medio=CREDITO apunta a la tarjeta (CuentaCaja con
    es_credito=True) usada, no a una cuenta real de caja — esa línea
    no impacta caja al confirmar, genera una Deuda con cuotas (ver
    `deuda` en el related_name de caja.models.Deuda.pago_compra) que
    van impactando de a una a medida que se confirman. Para
    medio=CUENTA_CORRIENTE queda directamente en None: no hay ninguna
    cuenta real ni tarjeta involucrada, la deuda es directo con el
    proveedor (Deuda tipo `otro`).

    `cotizacion`: solo se completa cuando `cuenta` NO es en pesos —
    cuántos pesos vale 1 unidad de esa moneda, según lo acordado en
    el momento del pago (no hay ninguna fuente automática de tipo de
    cambio en el sistema).
    """
    compra = models.ForeignKey(Compra, on_delete=models.CASCADE, related_name='pagos')
    medio  = models.CharField(max_length=20, choices=MedioPagoCompra.choices,
                 default=MedioPagoCompra.EFECTIVO)
    monto  = models.DecimalField(max_digits=14, decimal_places=2)
    cuenta = models.ForeignKey(
        'caja.CuentaCaja', on_delete=models.PROTECT,
        null=True, blank=True, related_name='pagos_compra',
    )
    cotizacion = models.DecimalField(
        'Cotización', max_digits=12, decimal_places=4, null=True, blank=True,
        help_text='Pesos por unidad de la moneda de la cuenta. Solo aplica si la cuenta no es en pesos.',
    )

    class Meta:
        verbose_name        = 'Pago de compra'
        verbose_name_plural = 'Pagos de compra'
        ordering            = ['id']

    def __str__(self):
        return f'{self.compra.numero} — {self.get_medio_display()}: {self.monto}'

    @property
    def monto_ars(self):
        """Equivalente en pesos de este pago (monto tal cual si ya es en pesos)."""
        if self.cotizacion and self.cuenta_id and self.cuenta.moneda != Moneda.ARS:
            return (self.monto * self.cotizacion).quantize(Decimal('0.01'))
        return self.monto


# ══════════════════════════════════════════════════════════════════
#  HELPER — borradores abandonados
# ══════════════════════════════════════════════════════════════════

HORAS_DESCARTE_BORRADOR = 24


def descartar_borradores_vencidos(excluir_pk=None):
    """
    Limpia los borradores de compra abandonados hace más de
    HORAS_DESCARTE_BORRADOR horas. Mismo criterio que su equivalente en
    ventas/models.py:

    1. Borrador nuevo genuino (nunca fue una compra real — sin lotes
       asociados): se borra directo, nunca tocó stock ni caja.
    2. Compra ANULADA reactivada para editar (ver `reactivar()`) y
       abandonada sin terminar: tiene ItemCompra/LoteCompra históricos
       reales detrás, así que NO se borra — se revierte a ANULADA (con
       los lotes desactivados otra vez), tal como estaba antes de tocar
       "Editar". Se mide el abandono con `fecha_modificacion` (que
       `reactivar()` actualiza a propósito), no `fecha_alta`.

    `excluir_pk` es el borrador que se está por editar en esta misma
    request — nunca hay que tocar el que el usuario está por retomar.
    """
    from .models import LoteCompra

    umbral = timezone.now() - timedelta(hours=HORAS_DESCARTE_BORRADOR)
    candidatos = Compra.objects.filter(estado=EstadoCompra.BORRADOR, fecha_modificacion__lt=umbral)
    if excluir_pk:
        candidatos = candidatos.exclude(pk=excluir_pk)

    pks_reactivados = set(
        LoteCompra.objects.filter(item_compra__compra__in=candidatos)
        .values_list('item_compra__compra_id', flat=True)
    )
    for compra in candidatos:
        if compra.pk in pks_reactivados:
            for item in compra.items.all():
                item.lotes.update(activo=False)
            compra.estado = EstadoCompra.ANULADA
            compra.save(update_fields=['estado'])
        else:
            compra.delete()


# ══════════════════════════════════════════════════════════════════
#  HELPER — número correlativo
# ══════════════════════════════════════════════════════════════════

def _proximo_numero_compra(prefijo):
    """
    Próximo `numero` libre con formato `<prefijo>-NNNNN`.

    Toma el MÁXIMO real ya usado con ese prefijo (no el del último id, que
    puede ser de otra serie — CMP vs FIN) y le suma 1, con guarda contra
    colisión. Mismo criterio que productos._proximo_correlativo().
    """
    patron = re.compile(rf'^{re.escape(prefijo)}-(\d+)$')
    maximo = 0
    for numero in (Compra.objects
                   .filter(numero__startswith=f'{prefijo}-')
                   .values_list('numero', flat=True)):
        m = patron.match(numero or '')
        if m:
            maximo = max(maximo, int(m.group(1)))
    n = maximo + 1
    while Compra.objects.filter(numero=f'{prefijo}-{n:05d}').exists():
        n += 1
    return f'{prefijo}-{n:05d}'


def _generar_numero_compra():
    return _proximo_numero_compra('CMP')


def _generar_numero_factura_inicial():
    """Serie propia (FIN-) para las cargas iniciales de stock — no se
    mezclan en la numeración de las compras reales (van a un historial
    aparte, ver views_factura_inicial.py)."""
    return _proximo_numero_compra('FIN')


# ══════════════════════════════════════════════════════════════════
#  LOTE DE COMPRA
# ══════════════════════════════════════════════════════════════════

def _generar_codigo_lote():
    """
    Genera un código único para el lote que se puede escanear.
    Formato: LT-AAAA-XXXXX donde AAAA es el año y XXXXX es un número correlativo.
    """
    from django.utils import timezone
    anio = timezone.now().year
    ultimo = LoteCompra.objects.filter(codigo__startswith=f'LT-{anio}').order_by('-id').first()
    if not ultimo:
        numero = 1
    else:
        try:
            numero = int(ultimo.codigo.split('-')[-1]) + 1
        except (ValueError, IndexError):
            numero = LoteCompra.objects.count() + 1
    return f'LT-{anio}-{numero:05d}'


class LoteCompra(models.Model):
    """
    Lote de compra que representa una entrada específica de stock.
    Cada lote tiene su propio costo, fecha de vencimiento y código único escaneable.
    Permite calcular ganancias reales al vender productos de diferentes lotes.
    """

    # — Identificación —
    codigo = models.CharField(
        max_length=20,
        unique=True,
        blank=True,
        help_text='Se genera automáticamente: LT-2025-00001'
    )

    # — Referencia al ítem de compra —
    # Nulo cuando el lote se generó desde un ajuste manual de stock
    # (ver productos/views_stock.py) en vez de una Compra real: no
    # pasó por compras, así que no hay ítem de compra al que atarlo.
    item_compra = models.ForeignKey(
        ItemCompra,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='lotes',
        verbose_name='Ítem de compra'
    )

    # — Producto y variante (snapshots para trazabilidad) —
    producto = models.ForeignKey(
        Producto,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='lotes',
        verbose_name='Producto'
    )
    combinacion = models.ForeignKey(
        CombinacionVariante,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='lotes',
        verbose_name='Combinación de variante'
    )

    # — Datos del lote —
    # DecimalField: un lote de un producto por kg/lt/mt/etc. puede tener
    # una cantidad fraccionaria (ej: 50.500 kg), no solo enteros.
    cantidad_inicial = models.DecimalField(
        'Cantidad inicial', max_digits=12, decimal_places=3,
        help_text='Cantidad de productos en este lote al momento de la compra.'
    )
    cantidad_actual = models.DecimalField(
        'Cantidad actual', max_digits=12, decimal_places=3,
        help_text='Cantidad disponible actualmente en este lote.'
    )
    costo_unitario = models.DecimalField(
        'Costo unitario',
        max_digits=14,
        decimal_places=4,
        help_text='Costo unitario de este lote (para cálculo de ganancias).'
    )

    # — Fecha de vencimiento —
    fecha_vencimiento = models.DateField(
        'Fecha de vencimiento',
        null=True,
        blank=True,
        help_text='Fecha de vencimiento del lote (requerido para productos perecederos).'
    )

    # — Fecha de compra —
    fecha_compra = models.DateField(
        'Fecha de compra',
        help_text='Fecha en que se realizó la compra de este lote.'
    )

    # — Estado —
    activo = models.BooleanField(
        default=True,
        help_text='Desactivar en lugar de eliminar para preservar trazabilidad.'
    )

    # — Auditoría —
    fecha_alta = models.DateTimeField(auto_now_add=True)
    fecha_modificacion = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Lote de compra'
        verbose_name_plural = 'Lotes de compra'
        ordering = ['-fecha_compra', '-fecha_alta']

    def __str__(self):
        return f'{self.codigo} - {self.producto.nombre if self.producto else "N/A"} ({self.cantidad_actual}/{self.cantidad_inicial})'

    def save(self, *args, **kwargs):
        if not self.codigo:
            self.codigo = _generar_codigo_lote()
        super().save(*args, **kwargs)

    @property
    def stock_disponible(self):
        """Cantidad disponible en este lote."""
        return self.cantidad_actual

    @property
    def porcentaje_restante(self):
        """Porcentaje de stock restante en el lote."""
        if self.cantidad_inicial == 0:
            return 0
        return round((self.cantidad_actual / self.cantidad_inicial) * 100, 2)

    def descontar_stock(self, cantidad):
        """
        Descuenta stock del lote. Lanza ValueError si no hay suficiente.

        Vuelve a leer la fila con select_for_update() antes de restar:
        si el caller ya la bloqueó (ej: _lotes_candidatos), esto es un
        no-op dentro de la misma transacción; si no, evita que dos
        transacciones concurrentes lean el mismo cantidad_actual y una
        de las dos restas se pierda.
        """
        lote = LoteCompra.objects.select_for_update().get(pk=self.pk)
        if cantidad > lote.cantidad_actual:
            raise ValueError(f'No hay suficiente stock en el lote {lote.codigo}. Disponible: {lote.cantidad_actual}, requerido: {cantidad}')
        lote.cantidad_actual = lote.cantidad_actual - cantidad
        lote.save(update_fields=['cantidad_actual', 'fecha_modificacion'])
        self.cantidad_actual = lote.cantidad_actual

    def agregar_stock(self, cantidad):
        """Agrega stock al lote (para devoluciones, correcciones, etc.). Misma protección que descontar_stock."""
        lote = LoteCompra.objects.select_for_update().get(pk=self.pk)
        lote.cantidad_actual = lote.cantidad_actual + cantidad
        lote.save(update_fields=['cantidad_actual', 'fecha_modificacion'])
        self.cantidad_actual = lote.cantidad_actual


# ══════════════════════════════════════════════════════════════════
#  PÉRDIDAS — control real de mermas (vencimiento, rotura, otro)
# ══════════════════════════════════════════════════════════════════

class MotivoPerdida(models.TextChoices):
    VENCIMIENTO = 'vencimiento', 'Vencimiento'
    ROTURA      = 'rotura',      'Rotura / daño'
    OTRO        = 'otro',        'Otro'


class Perdida(models.Model):
    """
    Registro de una pérdida de stock, siempre atada a un lote puntual
    (así se sabe qué costo se perdió realmente, no solo "bajó el
    stock"). Dos orígenes:

    - Automática: al vencer un lote (ver procesar_lotes_vencidos,
      que se dispara solo al visitar Inventario).
    - Manual: rotura, extravío o cualquier otro motivo, registrada
      desde Inventario sobre un lote específico.

    Snapshots (lote_codigo, producto_nombre, costo_unitario): igual
    que ConsumoLoteVenta — si el lote o el producto se borran/
    desactivan más adelante, el historial de pérdidas no se rompe.
    """
    lote = models.ForeignKey(
        LoteCompra, on_delete=models.SET_NULL,
        null=True, blank=True, related_name='perdidas',
    )
    lote_codigo_snapshot = models.CharField(max_length=20, blank=True)

    producto = models.ForeignKey(
        Producto, on_delete=models.SET_NULL,
        null=True, blank=True, related_name='perdidas',
    )
    producto_nombre_snapshot = models.CharField(max_length=255, blank=True)
    combinacion = models.ForeignKey(
        CombinacionVariante, on_delete=models.SET_NULL,
        null=True, blank=True, related_name='perdidas',
    )
    combinacion_desc_snapshot = models.CharField(max_length=300, blank=True)

    cantidad = models.DecimalField(max_digits=12, decimal_places=3)
    cantidad_recuperada = models.DecimalField(
        max_digits=12, decimal_places=3, default=0,
        help_text=(
            'Unidades de esta pérdida por vencimiento que después se vendieron '
            'igual (ver recuperar_perdidas_vencimiento). `cantidad` ya es lo '
            'que quedó perdido de verdad: se le restan.'
        ),
    )
    costo_unitario_snapshot = models.DecimalField(max_digits=14, decimal_places=4, default=0)
    precio_venta_unitario_snapshot = models.DecimalField(
        max_digits=14, decimal_places=4, default=0,
        help_text='Precio de venta del producto al momento de la pérdida — para saber no '
                   'solo lo que costó, sino lo que se dejó de facturar por venderlo.',
    )

    motivo = models.CharField(max_length=20, choices=MotivoPerdida.choices)
    motivo_detalle = models.CharField(max_length=300, blank=True)
    automatica = models.BooleanField(
        default=False,
        help_text='True si la generó el sistema al vencer el lote; False si se registró a mano.',
    )

    fecha = models.DateField(help_text='Fecha en que se detectó/registró la pérdida.')
    registrado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
        null=True, blank=True, related_name='perdidas_registradas',
    )
    fecha_alta = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name        = 'Pérdida'
        verbose_name_plural = 'Pérdidas'
        ordering            = ['-fecha', '-fecha_alta']

    def __str__(self):
        return f'{self.producto_nombre_snapshot} — {self.cantidad}u ({self.get_motivo_display()})'

    @property
    def costo_total(self):
        return self.cantidad * self.costo_unitario_snapshot

    @property
    def precio_venta_total(self):
        return self.cantidad * self.precio_venta_unitario_snapshot


@transaction.atomic
def registrar_perdida(lote, cantidad, motivo, motivo_detalle='', usuario=None,
                       automatica=False, fecha=None):
    """
    Da de baja `cantidad` unidades de `lote` por pérdida y deja
    registro en Perdida. Mantiene todo sincronizado en el mismo lugar:
    lote.cantidad_actual, Producto/CombinacionVariante.stock_actual, y
    un MovimientoStock (tipo=MERMA) para que quede también en el
    historial de stock que ya existe en Productos.
    """
    cantidad = Decimal(str(cantidad))
    if cantidad <= 0:
        raise ValueError('La cantidad debe ser mayor a 0.')
    # Un lote inactivo es de una compra anulada (o de un producto borrado):
    # su stock ya salió del producto — darlo de baja otra vez lo descontaría
    # dos veces.
    if not lote.activo:
        raise ValueError(f'El lote {lote.codigo} ya no está activo (su compra fue anulada).')
    if cantidad > lote.cantidad_actual:
        raise ValueError(
            f'El lote {lote.codigo} solo tiene {lote.cantidad_actual} unidad(es) disponibles.'
        )
    if motivo not in MotivoPerdida.values:
        raise ValueError(f'Motivo de pérdida inválido: {motivo}')

    from productos.models import MovimientoStock, TipoMovimiento

    lote.descontar_stock(cantidad)

    producto    = lote.producto
    combinacion = lote.combinacion

    if producto is not None:
        mov = MovimientoStock(
            producto    = producto,
            combinacion = combinacion,
            tipo        = TipoMovimiento.MERMA,
            cantidad    = cantidad,
            motivo      = motivo_detalle or dict(MotivoPerdida.choices).get(motivo, motivo),
            usuario     = usuario,
        )
        mov.save()  # ajusta Producto.stock_actual internamente

        if combinacion is not None:
            combinacion.stock_actual -= cantidad
            combinacion.save(update_fields=['stock_actual'])
            producto.sincronizar_stock_desde_combinaciones()

    return Perdida.objects.create(
        lote                       = lote,
        lote_codigo_snapshot       = lote.codigo,
        producto                   = producto,
        producto_nombre_snapshot   = producto.nombre if producto else '',
        combinacion                = combinacion,
        combinacion_desc_snapshot  = combinacion.descripcion_legible() if combinacion else '',
        cantidad                   = cantidad,
        costo_unitario_snapshot    = lote.costo_unitario,
        precio_venta_unitario_snapshot = producto.precio_venta if producto and producto.precio_venta else Decimal('0'),
        motivo                     = motivo,
        motivo_detalle             = motivo_detalle,
        automatica                 = automatica,
        fecha                      = fecha or timezone.localtime().date(),
        registrado_por             = usuario,
    )


def fecha_baja_vencido(fecha_vencimiento, dias_tolerancia):
    """Primer día en que un lote vencido ya no se puede vender: el día
    siguiente al vencimiento, más los días de tolerancia configurados."""
    return fecha_vencimiento + timedelta(days=dias_tolerancia + 1)


def procesar_lotes_vencidos(producto=None):
    """
    Da de baja como pérdida por vencimiento los lotes activos con stock
    que ya pasaron su vencimiento MÁS los días de tolerancia de
    Configuración → Ventas. Si ahí está apagada la baja automática, no
    hace nada: los lotes quedan como "vencidos" hasta que se vendan o se
    den de baja a mano.

    La pérdida se fecha el día en que el lote dejó de ser vendible
    (fecha_baja_vencido), no el día en que esto corre: así Estadísticas
    la cuenta en el período correcto aunque nadie haya abierto el sistema
    ese día.

    No hace falta un proceso que corra cada 24 h: se llama "perezosamente"
    justo antes de lo que depende de esto — al vender ese producto (ver
    ventas._resolver_y_consumir_lotes, con `producto`), al abrir
    Inventario, Stock y Estadísticas. Igual queda el comando
    `manage.py procesar_lotes_vencidos` por si se quiere programar.
    """
    from core.models import config_vencidos
    baja_automatica, dias_tolerancia = config_vencidos()
    if not baja_automatica:
        return []

    hoy = timezone.localtime().date()
    # Vendible hasta vencimiento + tolerancia (inclusive): se da de baja
    # cuando fecha_baja_vencido(...) <= hoy.
    limite = hoy - timedelta(days=dias_tolerancia)
    qs = LoteCompra.objects.filter(activo=True, cantidad_actual__gt=0, fecha_vencimiento__lt=limite)
    if producto is not None:
        qs = qs.filter(producto=producto)
    pks = list(qs.values_list('pk', flat=True))

    # Se procesa de a un lote, releyéndolo con lock y re-chequeando que
    # todavía tenga stock: como esto corre "perezosamente" en cada visita
    # a Inventario, dos visitas casi simultáneas (o dos pestañas) podían
    # intentar dar de baja el mismo lote y la segunda reventaba con
    # "no hay suficiente stock".
    perdidas = []
    for pk in pks:
        with transaction.atomic():
            lote = (
                LoteCompra.objects
                .select_for_update()
                .filter(pk=pk, activo=True, cantidad_actual__gt=0)
                .first()
            )
            if lote is None:
                continue   # otra visita ya lo procesó
            perdidas.append(registrar_perdida(
                lote            = lote,
                cantidad        = lote.cantidad_actual,
                motivo          = MotivoPerdida.VENCIMIENTO,
                motivo_detalle  = 'Vencimiento automático',
                usuario         = None,
                automatica      = True,
                fecha           = fecha_baja_vencido(lote.fecha_vencimiento, dias_tolerancia),
            ))
    return perdidas


def cantidad_recuperable_vencida(producto, combinacion=None):
    """Unidades dadas de baja automáticamente por vencimiento que todavía
    se pueden "recuperar" si aparecen en el mostrador y se venden."""
    from django.db.models import Sum
    qs = Perdida.objects.filter(
        producto=producto, motivo=MotivoPerdida.VENCIMIENTO, automatica=True,
        cantidad__gt=0, lote__activo=True,
    )
    qs = qs.filter(combinacion=combinacion) if combinacion is not None else qs.filter(combinacion__isnull=True)
    return qs.aggregate(t=Sum('cantidad'))['t'] or Decimal('0')


def recuperar_perdidas_vencimiento(producto, combinacion, cantidad, usuario=None):
    """
    Se está vendiendo mercadería que el sistema ya había dado de baja por
    vencimiento (físicamente seguía en el local). En vez de dejar el
    stock en negativo o rechazar la venta, devuelve esas unidades a su
    lote y las descuenta de la pérdida: la pérdida queda solo por lo que
    de verdad se tiró. Empieza por la pérdida más reciente.

    Solo toca pérdidas AUTOMÁTICAS: una pérdida cargada a mano es una
    decisión de alguien (se tiró, se rompió) y no se corrige sola.

    Devuelve [(lote, cantidad_recuperada, perdida), ...]. Puede recuperar
    menos de lo pedido si no alcanza. El que llama después consume esas
    unidades del lote como en cualquier venta.
    """
    from productos.models import MovimientoStock, TipoMovimiento

    restante = Decimal(str(cantidad))
    qs = (
        Perdida.objects.select_for_update()
        .filter(producto=producto, motivo=MotivoPerdida.VENCIMIENTO, automatica=True,
                cantidad__gt=0, lote__activo=True)
        .order_by('-fecha', '-fecha_alta')
    )
    qs = qs.filter(combinacion=combinacion) if combinacion is not None else qs.filter(combinacion__isnull=True)

    recuperado = []
    for perdida in qs:
        if restante <= 0:
            break
        tomar = min(restante, perdida.cantidad)
        lote = LoteCompra.objects.select_for_update().get(pk=perdida.lote_id)
        lote.cantidad_actual = lote.cantidad_actual + tomar
        lote.save(update_fields=['cantidad_actual', 'fecha_modificacion'])

        perdida.cantidad            = perdida.cantidad - tomar
        perdida.cantidad_recuperada = perdida.cantidad_recuperada + tomar
        perdida.save(update_fields=['cantidad', 'cantidad_recuperada'])

        # Vuelve al stock del producto (la venta lo descuenta enseguida).
        MovimientoStock(
            producto    = producto,
            combinacion = combinacion,
            tipo        = TipoMovimiento.RECUPERO_PERDIDA,
            cantidad    = tomar,
            motivo      = f'Se vendió mercadería del lote {lote.codigo}, dado de baja por vencimiento',
            usuario     = usuario,
        ).save()
        if combinacion is not None:
            comb = CombinacionVariante.objects.select_for_update().get(pk=combinacion.pk)
            comb.stock_actual += tomar
            comb.save(update_fields=['stock_actual'])
            producto.sincronizar_stock_desde_combinaciones()

        recuperado.append((lote, tomar, perdida))
        restante -= tomar
    return recuperado


# ══════════════════════════════════════════════════════════════════
#  FRACCIONAMIENTO — armar un producto empaquetado a partir de otro
#  a granel (ej: 50kg de manzana suelta → 50 bolsas de 1kg; una caja
#  de 1000 cucharitas → 10 paquetes de 100). El producto de origen no
#  se toca en su historial de compra: esto es una TRANSFORMACIÓN de
#  stock, no una compra ni una venta.
# ══════════════════════════════════════════════════════════════════

class Fraccionamiento(models.Model):
    """
    Registro de una operación de fraccionamiento. Guarda snapshots de
    ambos productos por si se eliminan más adelante — igual criterio
    que Perdida/ConsumoLoteVenta.
    """
    producto_origen = models.ForeignKey(
        Producto, on_delete=models.SET_NULL,
        null=True, blank=True, related_name='fraccionamientos_como_origen',
    )
    producto_origen_nombre_snapshot = models.CharField(max_length=255, blank=True)

    producto_destino = models.ForeignKey(
        Producto, on_delete=models.SET_NULL,
        null=True, blank=True, related_name='fraccionamientos_como_destino',
    )
    producto_destino_nombre_snapshot = models.CharField(max_length=255, blank=True)

    # Calculado solo (cantidad_total_origen / cantidad_paquetes), no se
    # carga a mano — queda de referencia para ver la equivalencia.
    # Ej: "Paquete x100" armado desde "Paquete x1000" → factor = 0.100.
    factor_conversion = models.DecimalField(
        max_digits=12, decimal_places=3,
        help_text='Cuánto de producto_origen equivale a una unidad de producto_destino (calculado).',
    )
    cantidad_paquetes = models.DecimalField(
        max_digits=12, decimal_places=3,
        help_text='Cuántas unidades de producto_destino se armaron.',
    )
    cantidad_total_origen = models.DecimalField(
        max_digits=12, decimal_places=3,
        help_text='Cuánto de producto_origen se usó para armar los paquetes.',
    )
    costo_unitario_calculado = models.DecimalField(
        max_digits=14, decimal_places=4,
        help_text='Costo de cada unidad de producto_destino, calculado desde el costo real de origen consumido.',
    )

    lote_destino = models.ForeignKey(
        LoteCompra, on_delete=models.SET_NULL,
        null=True, blank=True, related_name='fraccionamiento_de_origen',
        help_text='Lote creado para producto_destino con este fraccionamiento.',
    )

    notas = models.CharField(max_length=300, blank=True)
    creado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
        null=True, blank=True, related_name='fraccionamientos_creados',
    )
    fecha = models.DateField(help_text='Fecha en que se armaron los paquetes.')
    fecha_alta = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name        = 'Fraccionamiento'
        verbose_name_plural = 'Fraccionamientos'
        ordering            = ['-fecha', '-fecha_alta']

    def __str__(self):
        return (
            f'{self.producto_origen_nombre_snapshot} → '
            f'{self.cantidad_paquetes} × {self.producto_destino_nombre_snapshot}'
        )


@transaction.atomic
def fraccionar(producto_origen, producto_destino, cantidad_origen, cantidad_paquetes,
               usuario=None, notas='', fecha=None):
    """
    Descuenta `cantidad_origen` de producto_origen (consumiendo sus
    lotes activos, más viejo primero) y da de alta un lote nuevo de
    `cantidad_paquetes` unidades de producto_destino, con el costo
    calculado automáticamente a partir del costo real consumido de
    producto_origen.

    Ambos números son concretos y en la unidad de cada producto —
    nada de "factor de conversión" abstracto: "de esto usé 5, armé
    50" es como piensa cualquiera que arma paquetes a mano.

    No modifica ninguna Compra existente — es una transformación de
    stock aparte, con su propio registro (Fraccionamiento) para poder
    ver después de dónde salió cada paquete armado.
    """
    from productos.models import MovimientoStock, TipoMovimiento, cantidad_valida_para_unidad

    if producto_origen.pk == producto_destino.pk:
        raise ValueError('El producto de origen y el de destino no pueden ser el mismo.')
    if not producto_origen.gestiona_stock or not producto_destino.gestiona_stock:
        raise ValueError('Ambos productos deben tener "Gestiona stock" activado.')
    if producto_origen.gestiona_variantes or producto_destino.gestiona_variantes:
        raise ValueError('El fraccionamiento no soporta productos con variantes todavía.')
    if cantidad_origen <= 0:
        raise ValueError(f'La cantidad de "{producto_origen.nombre}" a usar debe ser mayor a 0.')
    if cantidad_paquetes <= 0:
        raise ValueError(f'La cantidad de "{producto_destino.nombre}" a armar debe ser mayor a 0.')
    if not cantidad_valida_para_unidad(producto_origen.unidad_medida, cantidad_origen):
        raise ValueError(
            f'"{producto_origen.nombre}" se maneja por {producto_origen.get_unidad_medida_display()} '
            f'— la cantidad a usar tiene que ser un número entero. Si necesitás repartirlo en fracciones '
            f'(ej. armar paquetes de más de un tamaño desde el mismo producto), cambiá su unidad de '
            f'medida a una que admita fracciones (litro, kg, metro...) y cargá el stock en esa unidad.'
        )
    if not cantidad_valida_para_unidad(producto_destino.unidad_medida, cantidad_paquetes):
        raise ValueError(
            f'"{producto_destino.nombre}" se maneja por {producto_destino.get_unidad_medida_display()} '
            f'— la cantidad a armar tiene que ser un número entero.'
        )

    total_a_consumir = cantidad_origen
    factor_conversion = (cantidad_origen / cantidad_paquetes).quantize(Decimal('0.001'))

    lotes = list(
        LoteCompra.objects
        .filter(activo=True, cantidad_actual__gt=0, producto=producto_origen, combinacion__isnull=True)
        .order_by('fecha_compra', 'fecha_alta')
    )
    if not lotes:
        raise ValueError(f'No hay lotes con stock disponible de "{producto_origen.nombre}".')

    restante = total_a_consumir
    costo_total_consumido = Decimal('0')
    for lote in lotes:
        if restante <= 0:
            break
        disponible = lote.cantidad_actual
        if disponible <= 0:
            continue
        tomar = min(restante, disponible)
        lote.descontar_stock(tomar)
        costo_total_consumido += tomar * lote.costo_unitario
        restante -= tomar

    if restante > 0:
        # Revertir lo ya consumido antes de fallar (transaction.atomic
        # ya lo haría al propagar la excepción, esto es solo defensivo).
        raise ValueError(
            f'Stock insuficiente de "{producto_origen.nombre}" para este fraccionamiento. '
            f'Faltan {restante} para completar los {cantidad_paquetes} paquete(s).'
        )

    # ── Movimiento de salida (producto de origen) ────────────────────
    # Un solo MovimientoStock para todo el consumo: ya quedó desglosado
    # lote por lote arriba (cada lote.descontar_stock ya se aplicó).
    MovimientoStock(
        producto = producto_origen,
        tipo     = TipoMovimiento.FRACCIONAMIENTO_S,
        cantidad = total_a_consumir,
        motivo   = f'Fraccionado en {cantidad_paquetes} unidad(es) de "{producto_destino.nombre}"',
        usuario  = usuario,
    ).save()

    costo_unitario_calculado = (costo_total_consumido / cantidad_paquetes).quantize(Decimal('0.0001'))

    # ── Lote nuevo + movimiento de entrada (producto de destino) ─────
    lote_destino = LoteCompra.objects.create(
        item_compra       = None,
        producto          = producto_destino,
        cantidad_inicial  = cantidad_paquetes,
        cantidad_actual   = cantidad_paquetes,
        costo_unitario    = costo_unitario_calculado,
        fecha_vencimiento = None,
        fecha_compra      = fecha or timezone.localtime().date(),
    )
    MovimientoStock(
        producto = producto_destino,
        tipo     = TipoMovimiento.FRACCIONAMIENTO_E,
        cantidad = cantidad_paquetes,
        motivo   = f'Armado desde "{producto_origen.nombre}"',
        usuario  = usuario,
    ).save()

    # El costo calculado pasa a ser el costo "actual" del producto DE
    # VERDAD (mismo mecanismo que el ajuste manual de stock — ver
    # StockAjusteAjax — y que activar_costo_referencia()): el lote que
    # se acaba de crear tiene item_compra=None, así que _ultimo_lote_real()
    # nunca lo cuenta como una Compra real. Sin esto, costo_actual y el
    # precio automático seguían mirando el costo de referencia viejo (o
    # 0 en un producto recién creado) en vez del costo real recién armado.
    producto_destino.costo = costo_unitario_calculado
    producto_destino.costo_activado_en = timezone.now()
    producto_destino.save(update_fields=['costo', 'costo_activado_en'])
    producto_destino.actualizar_costo_y_precio()

    return Fraccionamiento.objects.create(
        producto_origen                  = producto_origen,
        producto_origen_nombre_snapshot   = producto_origen.nombre,
        producto_destino                 = producto_destino,
        producto_destino_nombre_snapshot  = producto_destino.nombre,
        factor_conversion                 = factor_conversion,
        cantidad_paquetes                 = cantidad_paquetes,
        cantidad_total_origen             = total_a_consumir,
        costo_unitario_calculado          = costo_unitario_calculado,
        lote_destino                      = lote_destino,
        notas                             = notas,
        creado_por                        = usuario,
        fecha                             = fecha or timezone.localtime().date(),
    )