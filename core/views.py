from django.contrib.auth.views import LoginView, LogoutView
from django.contrib.auth.decorators import login_required
from django.db.models import F
from django.shortcuts import render
from django.urls import reverse, reverse_lazy
from django.utils import timezone

from .models import (
    DatosEmpresa, ConfiguracionArca, AmbienteArca, ConfiguracionVentas,
    ConfiguracionLimiteContable, recalcular_scoring_pendientes,
)
from .permisos import chequear_permiso
from .services_estadisticas.ventas import resumen_ganancia

from caja.models import (
    CuentaCaja, TipoCaja, TipoCuenta, CUENTA_EFECTIVO_DEFAULT_NOMBRE, TurnoCaja,
    CuentaPredeterminadaMedio, Celular, acreditar_plazos_fijos_vencidos,
)
from compras.models import LoteCompra
from productos.models import CategoriaProducto, EstadoProducto, Moneda, Producto
from asistencia.models import CanalNotificacion, PreferenciaAsistencia
from asistencia.services.alertas import productos_por_vencer
from catalogo.models import (
    ConfiguracionCatalogo, PlantillaCatalogo, PosicionBanner,
    PosicionBannerBento, TipoTileDestacado,
)
from catalogo.personalizacion import BORRADOR, para_el_editor
from catalogo.templatetags.catalogo_formato import precio
from catalogo.tintas import paletas, paletas_atrio, paletas_ronda, paletas_vidriera


class CustomLoginView(LoginView):
    template_name = 'core/login.html'
    redirect_authenticated_user = True

    def get_success_url(self):
        return reverse_lazy('core:home')

class CustomLogoutView(LogoutView):
    next_page = reverse_lazy('catalogo:home')

@login_required
def home(request):
    user = request.user
    hoy = timezone.localtime().date()

    # Scoring de clientes: la mora envejece sola sin que nadie toque la
    # ficha. Aprovechamos el paso por el inicio para poner al día, de a
    # tandas, los puntajes vencidos — igual que descartar_borradores_vencidos.
    # No hace falta una tarea programada aparte.
    recalcular_scoring_pendientes()
    # Mismo criterio para los plazos fijos: si alguno venció, se acredita
    # (capital + intereses) en su cuenta al pasar por el inicio — no hay
    # tareas programadas. Ver caja.models.acreditar_plazos_fijos_vencidos.
    acreditar_plazos_fijos_vencidos()

    permisos = {
        'ventas':       chequear_permiso(user, 'ver_ventas'),
        'compras':      chequear_permiso(user, 'ver_compras'),
        'productos':    chequear_permiso(user, 'ver_productos'),
        'proveedores':  chequear_permiso(user, 'ver_proveedores'),
        'stock':        chequear_permiso(user, 'ver_stock'),
        'caja':         chequear_permiso(user, 'ver_caja'),
        'clientes':     chequear_permiso(user, 'ver_clientes'),
        'usuarios':     chequear_permiso(user, 'ver_usuarios'),
        'celulares':    chequear_permiso(user, 'ver_celulares'),
    }

    ctx = {
        'fecha_actual': hoy,
        'permisos': permisos,
    }

    # ── KPIs de hoy (ventas) ────────────────────────────────────────
    if permisos['ventas']:
        ctx['kpi_ventas_hoy'] = resumen_ganancia(hoy, hoy)

    # ── Estado de la caja diaria ─────────────────────────────────────
    if permisos['caja']:
        ctx['turno_actual'] = TurnoCaja.turno_actual()

    # ── Alertas de stock / vencimientos ──────────────────────────────
    if permisos['productos'] or permisos['stock']:
        ctx['stock_bajo_count'] = Producto.objects.filter(
            gestiona_stock=True, stock_minimo__gt=0,
            stock_actual__lte=F('stock_minimo'),
        ).count()
        ctx['lotes_vencidos_count'] = LoteCompra.objects.filter(
            activo=True, cantidad_actual__gt=0, fecha_vencimiento__lt=hoy,
        ).count()
        ctx['lotes_por_vencer_count'] = LoteCompra.objects.filter(
            activo=True, cantidad_actual__gt=0,
            fecha_vencimiento__gte=hoy,
            fecha_vencimiento__lte=hoy + timezone.timedelta(days=30),
        ).count()

    # ── Pendientes operativos: vencimientos y stock bajo, SIN montos y
    # SIN deudas/cheques — eso es información financiera del negocio,
    # no algo que le corresponda a cualquier usuario con acceso a
    # productos/stock (a diferencia de la plata que se debe, esto es
    # mercadería: cualquiera que reponga o venda necesita saberlo).
    pendientes = []

    if permisos['productos'] or permisos['stock']:
        for lote in productos_por_vencer(30, hoy=hoy)['lotes'][:5]:
            pendientes.append({
                'icono': 'vencimiento',
                'titulo': lote['producto_nombre'],
                'detalle': f"Lote {lote['codigo']}",
                'dias_restantes': lote['dias_restantes'],
                'url': reverse('core:estadisticas_productos'),
            })

        productos_stock_bajo = Producto.objects.filter(
            gestiona_stock=True, stock_minimo__gt=0,
            stock_actual__lte=F('stock_minimo'),
        ).order_by('stock_actual')[:5]
        for p in productos_stock_bajo:
            pendientes.append({
                'icono': 'stock',
                'titulo': p.nombre,
                'detalle': f"Quedan {p.stock_actual} (mínimo {p.stock_minimo})",
                'dias_restantes': None,
                'url': reverse('productos:stock'),
            })

    pendientes.sort(key=lambda p: -1 if p['dias_restantes'] is None else p['dias_restantes'])
    ctx['pendientes'] = pendientes[:6]
    ctx['pendientes_restantes'] = max(0, len(pendientes) - 6)

    # ── Recordatorio de recargas de celular (Herramientas) ───────────
    # Aparte de "Pendientes de mercadería": no es stock, y solo lo ve
    # quien tiene el permiso de la herramienta (a pedido, no es algo
    # que le corresponda ver a cualquier usuario).
    if permisos['celulares']:
        vencidas_o_proximas = [
            c for c in Celular.objects.filter(activo=True, frecuencia_recarga_dias__isnull=False)
            if c.dias_para_recarga is not None and c.dias_para_recarga <= 7
        ]
        vencidas_o_proximas.sort(key=lambda c: c.dias_para_recarga)
        ctx['recargas_pendientes'] = [
            {
                'numero': c.numero,
                'titular': c.titular,
                'dias_para_recarga': c.dias_para_recarga,
            }
            for c in vencidas_o_proximas[:6]
        ]
        ctx['recargas_pendientes_url'] = reverse('caja:celulares')

    return render(request, 'core/home.html', ctx)

@login_required
def mi_perfil(request):
    return render(request, 'core/mi_perfil.html')

@login_required
def configuracion(request):
    cuentas = (
        CuentaCaja.objects
        .filter(caja=TipoCaja.GRANDE)
        .exclude(nombre=CUENTA_EFECTIVO_DEFAULT_NOMBRE)
        .order_by('-activa', 'orden', 'nombre')
    )
    # Cuentas que pueden ser destino de un cobro (para el selector de
    # "cuenta por defecto por medio de pago"): activas, no tarjeta de
    # crédito propia. El efectivo ya quedó afuera por nombre.
    cuentas_para_cobro = [c for c in cuentas if c.activa and not c.es_credito]
    _predet = CuentaPredeterminadaMedio.como_dict()
    medios_predeterminables = [
        {'valor': v, 'label': l, 'cuenta_pk': _predet.get(v)}
        for v, l in CuentaPredeterminadaMedio.Medio.choices
    ]

    return render(request, 'core/configuracion.html', {
        'datos_empresa':        DatosEmpresa.get_solo(),
        'puede_editar_empresa': chequear_permiso(request.user, 'editar_empresa'),
        'cuentas':              cuentas,
        'cuentas_para_cobro':   cuentas_para_cobro,
        'medios_predeterminables': medios_predeterminables,
        'puede_editar_cuentas': chequear_permiso(request.user, 'editar_cuentas'),
        'monedas':              Moneda.choices,
        # 'gestionar_notificaciones' está en PERMISOS_RESTRINGIDOS: solo
        # un superusuario puede otorgarlo (ver filtrar_permisos_otorgables),
        # pero una vez otorgado a alguien —típicamente el dueño del
        # negocio— esa persona puede configurar esto sin ser superusuario.
        'puede_editar_asistencia': chequear_permiso(request.user, 'gestionar_notificaciones'),
        'preferencia_asistencia': PreferenciaAsistencia.get_solo(),
        'canales_notificacion':   CanalNotificacion.choices,
        'configuracion_arca':     ConfiguracionArca.get_solo(),
        'ambientes_arca':         AmbienteArca.choices,
        # Preferencias operativas de ventas — sección "Ventas". La gestiona
        # el dueño (mismo permiso que Datos de la empresa).
        'configuracion_ventas':   ConfiguracionVentas.get_solo(),
        'puede_editar_config_ventas': chequear_permiso(request.user, 'editar_empresa'),
        # Formulario de Límite contable (el resumen calculado se ve en
        # Estadísticas → Resumen, no acá — ver views_estadisticas.resumen).
        'configuracion_limite_contable': ConfiguracionLimiteContable.get_solo(),
        'puede_editar_limite_contable': chequear_permiso(request.user, 'editar_empresa'),
    })


def _secciones_manual_visibles(user):
    """Qué partes del manual ve este usuario: las mismas condiciones que
    usa el menú lateral (core/base.html) y cada pantalla. Quien no tiene
    permiso para una pantalla tampoco ve cómo se usa — el contenido ni
    siquiera se manda al navegador (no es un ocultado por CSS)."""
    p = lambda codigo: chequear_permiso(user, codigo)
    v = {
        # Configuración (los bloques que la propia pantalla muestra)
        'config_empresa': p('editar_empresa'),
        'config_cuentas': p('editar_cuentas'),
        'config_notificaciones': p('gestionar_notificaciones'),
        # Usuarios
        'usuarios': p('ver_usuarios'),
        'usuarios_crear': p('crear_usuarios'),
        'usuarios_editar': p('editar_usuarios'),
        'usuarios_eliminar': p('eliminar_usuarios'),
        'roles_crear': p('crear_roles'),
        'roles_editar': p('editar_roles'),
        'roles_eliminar': p('eliminar_roles'),
        'usuarios_permisos': p('gestionar_permisos'),
        'roles': p('ver_roles'),
        # Ventas y presupuestos
        'ventas_crear': p('crear_ventas'),
        'ventas_ver': p('ver_ventas'),
        'ventas_corregir': p('editar_ventas') or p('eliminar_ventas'),
        'devoluciones': p('registrar_devoluciones'),
        'balanza': p('ver_balanza'),
        'presupuestos_crear': p('crear_presupuestos'),
        'presupuestos_ver': p('ver_presupuestos'),
        # Compras
        'compras_crear': p('crear_compras'),
        'compras_ver': p('ver_compras'),
        # Catálogo
        'clientes': p('ver_clientes'),
        'clientes_crear': p('crear_clientes'),
        'clientes_editar': p('editar_clientes'),
        'clientes_eliminar': p('eliminar_clientes'),
        'productos': p('ver_productos'),
        'productos_editar': p('crear_productos') or p('editar_productos'),
        'productos_eliminar': p('eliminar_productos'),
        'productos_importar': p('crear_productos') and p('editar_productos'),
        'listas_descuento': p('gestionar_listas_descuento'),
        'stock': p('ver_stock'),
        'stock_ajustar': p('ajustar_stock'),
        'paquetes': p('gestionar_paquetes'),
        'ofertas': p('gestionar_ofertas'),
        'proveedores': p('ver_proveedores'),
        'proveedores_crear': p('crear_proveedores'),
        'proveedores_editar': p('editar_proveedores'),
        'proveedores_eliminar': p('eliminar_proveedores'),
        'pedidos': p('ver_pedidos'),
        'catalogo_online': p('editar_catalogo'),
        # Caja y finanzas
        'caja': p('ver_caja'),
        'caja_turno': p('ver_caja') and p('abrir_cerrar_turno'),
        'caja_mov_turno': p('ver_caja') and p('crear_gastos'),
        'reabrir_turno': p('ver_caja') and p('reabrir_turno'),
        'gastos': p('ver_gastos'),
        'transacciones': p('ver_transacciones'),
        'deudas': p('ver_deudas'),
        'cobros': p('ver_cuentas_cobrar'),
        'cheques': p('ver_cheques'),
        'recargos': p('ver_recargos'),
        'bienes': p('ver_bienes'),
        # Estadísticas
        'est_resumen': p('ver_estadisticas'),
        'est_ventas': p('ver_ventas'),
        'est_compras': p('ver_compras'),
        'est_productos': p('ver_productos'),
        'est_clientes': p('ver_clientes'),
        'est_caja': p('ver_caja'),
        # Herramientas
        'notas': p('ver_notas'),
        'factura_inicial': p('usar_factura_inicial'),
        'celulares': p('ver_celulares'),
        'superusuario': user.is_superuser,
    }
    v['ventas'] = v['ventas_crear'] or v['ventas_ver'] or v['balanza']
    v['presupuestos'] = v['presupuestos_crear'] or v['presupuestos_ver']
    v['compras'] = v['compras_crear'] or v['compras_ver']
    v['catalogo'] = (v['productos'] or v['stock'] or v['paquetes'] or v['ofertas']
                     or v['proveedores'] or v['catalogo_online'] or v['compras_crear']
                     or v['pedidos'])
    v['caja_seccion'] = v['caja'] or v['gastos'] or v['transacciones']
    v['finanzas'] = (v['caja_seccion'] or v['deudas'] or v['cobros'] or v['cheques']
                     or v['recargos'] or v['bienes'])
    v['estadisticas'] = (v['est_resumen'] or v['est_ventas'] or v['est_compras']
                         or v['est_productos'] or v['est_clientes'] or v['est_caja'])
    v['personas'] = v['clientes'] or v['usuarios']
    # Recomendaciones: cada consejo depende de una pantalla; si no aplica
    # ninguno, la sección entera no se muestra.
    v['recomendaciones'] = (v['config_empresa'] or v['config_cuentas'] or v['caja_turno']
                            or v['ventas_crear'] or v['ventas_corregir'] or v['compras_ver']
                            or v['stock_ajustar'] or v['usuarios_permisos'] or v['cobros'])
    return v


@login_required
def manual_usuario(request):
    return render(request, 'core/manual.html', {'ver': _secciones_manual_visibles(request.user)})


@login_required
def catalogo_online(request):
    """Pantalla dedicada al catálogo público — plantilla, textos y slides.
    Antes vivía como una sección más dentro de Configuración; se sacó a su
    propio ítem del menú para tener más espacio (ver core/templates/core/
    base.html) y una vista previa en vivo más grande."""
    productos_para_hero = (
        Producto.objects
        .filter(publicado=True, estado__in=[EstadoProducto.ACTIVO, EstadoProducto.AGOTADO])
        .order_by('es_paquete', 'nombre')
        .prefetch_related('imagenes')
    )
    config_catalogo = ConfiguracionCatalogo.get_solo()
    # Lo que quedó a medio editar en otra visita no tiene que aparecer en la vista previa.
    request.session.pop(BORRADOR, None)
    # El color por default depende de la plantilla ACTIVA — si no, el
    # selector de color arranca mostrando naranja/navy (los de "almacen")
    # aunque el catálogo real esté en "bento"/"kinetic", y el preview en
    # vivo termina repintando mal apenas carga.
    defaults_color_por_plantilla = {
        PlantillaCatalogo.BENTO: (
            ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_BENTO,
            ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_SECUNDARIO_BENTO,
        ),
        PlantillaCatalogo.KINETIC: (
            ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_KINETIC,
            ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_SECUNDARIO_KINETIC,
        ),
        PlantillaCatalogo.LUMINA: (
            ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_LUMINA,
            ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_SECUNDARIO_LUMINA,
        ),
        PlantillaCatalogo.EDITORIAL: (
            ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_EDITORIAL,
            ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_SECUNDARIO_EDITORIAL,
        ),
        PlantillaCatalogo.IMPRENTA: (
            ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_IMPRENTA,
            ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_SECUNDARIO_IMPRENTA,
        ),
    }
    default_color_marca_actual, default_color_marca_secundario_actual = defaults_color_por_plantilla.get(
        config_catalogo.plantilla,
        (ConfiguracionCatalogo.DEFAULT_COLOR_MARCA, ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_SECUNDARIO),
    )
    # Mismo criterio que arriba pero para el valor REAL guardado (no el
    # default) — cada plantilla tiene sus propios campos de color desde
    # ahora, así que el input tiene que arrancar mostrando el de la
    # plantilla activa, no siempre el de "almacen".
    valores_color_por_plantilla = {
        PlantillaCatalogo.BENTO: (config_catalogo.color_marca_bento, config_catalogo.color_marca_secundario_bento),
        PlantillaCatalogo.LUMINA: (config_catalogo.color_marca_lumina, config_catalogo.color_marca_secundario_lumina),
        PlantillaCatalogo.KINETIC: (config_catalogo.color_marca_kinetic, config_catalogo.color_marca_secundario_kinetic),
        PlantillaCatalogo.EDITORIAL: (
            config_catalogo.color_marca_editorial,
            config_catalogo.color_marca_secundario_editorial,
        ),
        PlantillaCatalogo.IMPRENTA: (
            config_catalogo.color_marca_imprenta,
            config_catalogo.color_marca_secundario_imprenta,
        ),
    }
    color_marca_actual, color_marca_secundario_actual = valores_color_por_plantilla.get(
        config_catalogo.plantilla,
        (config_catalogo.color_marca, config_catalogo.color_marca_secundario),
    )
    banners_almacen = config_catalogo.banners.all()
    grupos_banners_almacen = [
        {
            'codigo': PosicionBanner.DEBAJO_HERO,
            'titulo': 'Debajo del hero',
            'descripcion': 'Cartel ancho de apertura, antes de los accesos de categorías y marcas.',
            'banners': banners_almacen.filter(posicion=PosicionBanner.DEBAJO_HERO),
        },
        {
            'codigo': PosicionBanner.ANTES_GRILLA,
            'titulo': 'Arriba de los productos',
            'descripcion': 'Cartel integrado al sector de productos, junto a los filtros.',
            'banners': banners_almacen.filter(posicion=PosicionBanner.ANTES_GRILLA),
        },
        {
            'codigo': PosicionBanner.ANTES_DESTACADOS,
            'titulo': 'Antes de Destacados',
            'descripcion': 'Separador ancho previo a la vidriera de productos destacados.',
            'banners': banners_almacen.filter(posicion=PosicionBanner.ANTES_DESTACADOS),
        },
        {
            'codigo': PosicionBanner.ANTES_COMBOS,
            'titulo': 'Antes de Combos',
            'descripcion': 'Separador ancho previo a los combos armados.',
            'banners': banners_almacen.filter(posicion=PosicionBanner.ANTES_COMBOS),
        },
    ]
    tiles_almacen = config_catalogo.tiles_destacados.all()
    grupos_tiles_almacen = [
        {
            'codigo': TipoTileDestacado.CATEGORIA,
            'titulo': 'Categorías',
            'descripcion': 'Accesos visuales que aplican directamente el filtro de categoría.',
            'tiles': tiles_almacen.filter(tipo=TipoTileDestacado.CATEGORIA),
        },
        {
            'codigo': TipoTileDestacado.MARCA,
            'titulo': 'Marcas',
            'descripcion': 'Accesos visuales que filtran por el nombre de la marca.',
            'tiles': tiles_almacen.filter(tipo=TipoTileDestacado.MARCA),
        },
    ]
    banners_bento = config_catalogo.banners_bento.all()
    grupos_banners_bento = [
        {
            'codigo': 'novedades',
            'titulo': 'Novedades',
            'descripcion': 'Tarjetas apaisadas que se recorren en un rail debajo de las categorías.',
            'posicion_default': PosicionBannerBento.NOVEDADES,
            'banners': banners_bento.filter(posicion=PosicionBannerBento.NOVEDADES),
        },
        {
            'codigo': 'promos',
            'titulo': 'Promos del mes',
            'descripcion': 'Piezas verticales de la grilla promocional.',
            'posicion_default': PosicionBannerBento.PROMOS_MES,
            'banners': banners_bento.filter(posicion=PosicionBannerBento.PROMOS_MES),
        },
        {
            'codigo': 'franjas',
            'titulo': 'Franjas anchas',
            'descripcion': 'Banners horizontales que separan Destacados o Combos.',
            'posicion_default': PosicionBannerBento.ANTES_DESTACADOS,
            'banners': banners_bento.filter(posicion__in=[
                PosicionBannerBento.ANTES_DESTACADOS,
                PosicionBannerBento.ANTES_COMBOS,
            ]),
        },
    ]
    return render(request, 'core/catalogo_online.html', {
        'datos_empresa':          DatosEmpresa.get_solo(),
        'configuracion_catalogo': config_catalogo,
        'plantillas_catalogo':    PlantillaCatalogo.choices,
        'puede_editar_catalogo':  chequear_permiso(request.user, 'editar_catalogo'),
        'productos_para_hero':    productos_para_hero,
        # Para elegir con la foto a la vista lo que va en el plato y en la revista.
        'productos_para_elegir':  [{
            'id': p.pk, 'nombre': p.nombre, 'combo': p.es_paquete,
            'precio': f'${precio(p.precio_venta)}' if p.precio_venta is not None else '',
            'foto': next((i.imagen.url for i in p.imagenes.all() if i.imagen), ''),
        } for p in productos_para_hero],
        'armado':                 para_el_editor(config_catalogo),
        'categorias_para_tiles':  CategoriaProducto.objects.filter(activo=True).order_by('orden', 'nombre'),
        'grupos_banners_almacen': grupos_banners_almacen,
        'grupos_tiles_almacen':   grupos_tiles_almacen,
        'grupos_banners_bento':   grupos_banners_bento,
        'default_hero_subtitulo': ConfiguracionCatalogo.DEFAULT_HERO_SUBTITULO,
        'default_sobre_nosotros': ConfiguracionCatalogo.DEFAULT_SOBRE_NOSOTROS,
        'default_color_marca':    ConfiguracionCatalogo.DEFAULT_COLOR_MARCA,
        'default_color_marca_secundario': ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_SECUNDARIO,
        'default_color_marca_bento': ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_BENTO,
        'default_color_marca_secundario_bento': ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_SECUNDARIO_BENTO,
        # Fondo — exclusivo de Bento, no cambia de valor según la plantilla
        # activa (a diferencia de color_marca_actual/etc. arriba), así que
        # va directo sin pasar por el mecanismo de resolución por plantilla.
        'default_color_fondo_bento': ConfiguracionCatalogo.DEFAULT_COLOR_FONDO_BENTO,
        'default_color_fondo_bento_oscuro': ConfiguracionCatalogo.DEFAULT_COLOR_FONDO_BENTO_OSCURO,
        'color_fondo_bento_actual': config_catalogo.color_fondo_bento,
        'color_fondo_bento_oscuro_actual': config_catalogo.color_fondo_bento_oscuro,
        'default_color_marca_kinetic': ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_KINETIC,
        'default_color_marca_secundario_kinetic': ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_SECUNDARIO_KINETIC,
        'default_color_marca_lumina': ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_LUMINA,
        'default_color_marca_secundario_lumina': ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_SECUNDARIO_LUMINA,
        'default_color_marca_editorial': ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_EDITORIAL,
        'default_color_marca_secundario_editorial': ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_SECUNDARIO_EDITORIAL,
        'default_color_marca_imprenta': ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_IMPRENTA,
        'default_color_marca_secundario_imprenta': ConfiguracionCatalogo.DEFAULT_COLOR_MARCA_SECUNDARIO_IMPRENTA,
        'paletas_imprenta': paletas(),
        'paletas_vidriera': paletas_vidriera(),
        'paletas_atrio': paletas_atrio(),
        'paletas_ronda': paletas_ronda(),
        'default_color_marca_actual': default_color_marca_actual,
        'default_color_marca_secundario_actual': default_color_marca_secundario_actual,
        'color_marca_actual': color_marca_actual,
        'color_marca_secundario_actual': color_marca_secundario_actual,
        'default_nav_catalogo':   ConfiguracionCatalogo.DEFAULT_NAV_CATALOGO,
        'default_nav_ofertas':    ConfiguracionCatalogo.DEFAULT_NAV_OFERTAS,
        'default_nav_combos':     ConfiguracionCatalogo.DEFAULT_NAV_COMBOS,
        'default_nav_tienda':     ConfiguracionCatalogo.DEFAULT_NAV_TIENDA,
        'default_institucional_titulo': ConfiguracionCatalogo.DEFAULT_INSTITUCIONAL_TITULO,
        'default_institucional_bajada': ConfiguracionCatalogo.DEFAULT_INSTITUCIONAL_BAJADA,
        'default_destacado1_titulo': ConfiguracionCatalogo.DEFAULT_DESTACADO1_TITULO,
        'default_destacado1_texto':  ConfiguracionCatalogo.DEFAULT_DESTACADO1_TEXTO,
        'default_destacado2_titulo': ConfiguracionCatalogo.DEFAULT_DESTACADO2_TITULO,
        'default_destacado2_texto':  ConfiguracionCatalogo.DEFAULT_DESTACADO2_TEXTO,
        'default_destacado3_titulo': ConfiguracionCatalogo.DEFAULT_DESTACADO3_TITULO,
        'default_destacado3_texto':  ConfiguracionCatalogo.DEFAULT_DESTACADO3_TEXTO,
    })
