# caja/views_inversiones.py
#
# Finanzas → Inversiones. Por ahora un solo tipo: plazo fijo tradicional.
# La lógica (cálculo, validaciones, movimientos de caja, acreditación al
# vencer) vive en caja.models.PlazoFijo — acá solo se resuelven permisos,
# se parsea lo que manda el navegador y se arma el JSON de la pantalla.
# Mismo patrón que views_bienes.py: una vista de página + listar / crear /
# eliminar por AJAX.

import json
from datetime import date
from decimal import Decimal, InvalidOperation

from django.contrib.auth.mixins import LoginRequiredMixin
from django.db import transaction
from django.http import JsonResponse
from django.shortcuts import render, get_object_or_404
from django.utils import timezone
from django.views import View

from core.permisos import chequear_permiso
from productos.models import Moneda

from .models import (
    PlazoFijo, EstadoPlazoFijo,
    acreditar_plazos_fijos_vencidos, cuentas_validas_plazo_fijo,
    PLAZO_FIJO_DIAS_MAX, PLAZO_FIJO_TNA_MAX,
)

PERMISO_VER      = 'ver_inversiones'
PERMISO_CREAR    = 'crear_inversiones'
PERMISO_ELIMINAR = 'eliminar_inversiones'


def _etiqueta_cuenta(cuenta):
    partes = [cuenta.nombre]
    if cuenta.titular:
        partes.append(cuenta.titular)
    if cuenta.terminada_en:
        partes.append(f'…{cuenta.terminada_en}')
    return ' · '.join(partes)


def _nombre(usuario):
    if not usuario:
        return '—'
    return usuario.get_full_name() or usuario.username


def _serializar(pf, hoy):
    transcurridos = max(0, min(pf.dias, (hoy - pf.fecha_constitucion).days))
    return {
        'pk':                    pf.pk,
        'numero':                pf.numero,
        'estado':                pf.estado,
        'estado_display':        pf.get_estado_display(),
        'moneda':                pf.moneda,
        'monto':                 str(pf.monto),
        'interes':               str(pf.interes),
        'monto_a_cobrar':        str(pf.monto_a_cobrar),
        'tna':                   pf.tna_display,
        'dias':                  pf.dias,
        'dias_transcurridos':    transcurridos,
        'dias_restantes':        (pf.fecha_vencimiento - hoy).days,
        'fecha_constitucion':    pf.fecha_constitucion.isoformat(),
        'fecha_vencimiento':     pf.fecha_vencimiento.isoformat(),
        'cuenta_origen':         _etiqueta_cuenta(pf.cuenta_origen),
        'cuenta_origen_pk':      pf.cuenta_origen_id,
        'cuenta_acreditacion':   _etiqueta_cuenta(pf.cuenta_acreditacion),
        'cuenta_acreditacion_pk': pf.cuenta_acreditacion_id,
        'misma_cuenta':          pf.cuenta_origen_id == pf.cuenta_acreditacion_id,
        'notas':                 pf.notas,
        'creado_por':            _nombre(pf.creado_por),
        'fecha_alta':            timezone.localtime(pf.fecha_alta).strftime('%d/%m/%Y %H:%M'),
        'acreditado_el': (
            timezone.localtime(pf.acreditado_el).strftime('%d/%m/%Y %H:%M') if pf.acreditado_el else ''
        ),
    }


def _resumen_por_moneda(hoy):
    """Lo que la pantalla muestra arriba, por moneda (nunca se mezclan):
    cuánto está invertido ahora, cuánto vuelve, el próximo vencimiento y
    cuánto se ganó en intereses ya cobrados. Siempre sobre TODOS los plazos
    fijos — no depende del filtro de la tabla."""
    labels = dict(Moneda.choices)
    por_moneda = {}
    for pf in PlazoFijo.objects.order_by('fecha_vencimiento', 'pk'):
        r = por_moneda.setdefault(pf.moneda, {
            'moneda': pf.moneda, 'label': labels.get(pf.moneda, pf.moneda),
            'invertido': Decimal('0'), 'a_cobrar': Decimal('0'),
            'intereses_cobrados': Decimal('0'), 'vigentes': 0,
            'proximo': None,
        })
        if pf.estado == EstadoPlazoFijo.VIGENTE:
            r['invertido'] += pf.monto
            r['a_cobrar'] += pf.monto_a_cobrar
            r['vigentes'] += 1
            if r['proximo'] is None:
                r['proximo'] = {
                    'numero': pf.numero,
                    'fecha_vencimiento': pf.fecha_vencimiento.isoformat(),
                    'dias_restantes': (pf.fecha_vencimiento - hoy).days,
                    'monto_a_cobrar': str(pf.monto_a_cobrar),
                }
        else:
            r['intereses_cobrados'] += pf.interes
    return [
        {**r, 'invertido': str(r['invertido']), 'a_cobrar': str(r['a_cobrar']),
         'intereses_cobrados': str(r['intereses_cobrados'])}
        for r in sorted(por_moneda.values(), key=lambda x: x['moneda'] != Moneda.ARS)
    ]


class InversionesView(LoginRequiredMixin, View):
    def get(self, request):
        puede_ver = chequear_permiso(request.user, PERMISO_VER)
        puede_crear = puede_ver and chequear_permiso(request.user, PERMISO_CREAR)
        cuentas = []
        if puede_crear:
            cuentas = [
                {
                    'pk': c.pk,
                    'etiqueta': _etiqueta_cuenta(c),
                    'moneda': c.moneda,
                    'saldo': str(c.saldo),
                }
                for c in cuentas_validas_plazo_fijo()
            ]
        return render(request, 'caja/inversiones.html', {
            'puede_ver':      puede_ver,
            'puede_crear':    puede_crear,
            'puede_eliminar': puede_ver and chequear_permiso(request.user, PERMISO_ELIMINAR),
            'cuentas':        cuentas,   # al JS vía json_script (escapa </script>)
            'hoy':            timezone.localdate().isoformat(),
            'dias_max':       PLAZO_FIJO_DIAS_MAX,
            'tna_max':        str(PLAZO_FIJO_TNA_MAX),
        })


class PlazosFijosListarAjax(LoginRequiredMixin, View):
    def get(self, request):
        if not chequear_permiso(request.user, PERMISO_VER):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        acreditados = acreditar_plazos_fijos_vencidos()
        hoy = timezone.localdate()

        qs = PlazoFijo.objects.select_related(
            'cuenta_origen', 'cuenta_acreditacion', 'creado_por',
        )
        estado = request.GET.get('estado', 'vigentes')
        if estado == 'vigentes':
            qs = qs.filter(estado=EstadoPlazoFijo.VIGENTE).order_by('fecha_vencimiento', 'pk')
        elif estado == 'cobrados':
            qs = qs.filter(estado=EstadoPlazoFijo.COBRADO).order_by('-fecha_vencimiento', '-pk')
        else:
            qs = qs.order_by('-estado', 'fecha_vencimiento', 'pk')  # vigentes primero

        return JsonResponse({
            'results': [_serializar(pf, hoy) for pf in qs],
            'resumen': _resumen_por_moneda(hoy),
            # Para avisar en pantalla "se acreditó tal plazo fijo" si el
            # cobro automático ocurrió justo en esta carga.
            'acreditados_ahora': [
                {'numero': pf.numero, 'monto_a_cobrar': str(pf.monto_a_cobrar), 'moneda': pf.moneda}
                for pf in acreditados
            ],
        })


def _decimal(valor):
    if valor in (None, ''):
        return None
    try:
        return Decimal(str(valor).replace(',', '.'))
    except InvalidOperation:
        raise ValueError('Revisá los números: hay un valor que no es válido.')


class PlazoFijoCrearAjax(LoginRequiredMixin, View):
    """
    POST JSON:
    {
        "cuenta_origen_pk": 20,
        "cuenta_acreditacion_pk": 20,       // opcional — vacío = la misma
        "monto": "1000",
        "tna": "30.5",                      // % nominal anual, como lo informa el banco
        "dias": 30,
        "fecha_constitucion": "2026-11-14",
        "notas": "Certificado 123"
    }
    """

    def post(self, request):
        if not chequear_permiso(request.user, PERMISO_CREAR):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        try:
            monto = _decimal(body.get('monto'))
            tna = _decimal(body.get('tna'))
            try:
                dias = int(body.get('dias'))
            except (TypeError, ValueError):
                raise ValueError('Indicá el plazo en días.')
            fecha_raw = (body.get('fecha_constitucion') or '').strip()
            try:
                fecha = date.fromisoformat(fecha_raw) if fecha_raw else timezone.localdate()
            except ValueError:
                raise ValueError('La fecha no es válida.')

            pf = PlazoFijo.constituir(
                cuenta_origen_pk=body.get('cuenta_origen_pk'),
                cuenta_acreditacion_pk=body.get('cuenta_acreditacion_pk') or None,
                monto=monto,
                tna=tna,
                dias=dias,
                fecha_constitucion=fecha,
                notas=str(body.get('notas') or '')[:2000],
                usuario=request.user,
            )
        except ValueError as exc:
            return JsonResponse({'error': str(exc)}, status=400)

        return JsonResponse({
            'ok': True,
            'pk': pf.pk,
            'numero': pf.numero,
            'estado': pf.estado,
            'monto_a_cobrar': str(pf.monto_a_cobrar),
            'fecha_vencimiento': pf.fecha_vencimiento.isoformat(),
        })


class PlazoFijoEliminarAjax(LoginRequiredMixin, View):
    """Solo para corregir una carga equivocada: borra el plazo fijo y todos
    sus movimientos de caja (el egreso y, si ya se cobró, también los
    ingresos), como si nunca hubiera existido. No es una cancelación."""

    def post(self, request):
        if not chequear_permiso(request.user, PERMISO_ELIMINAR):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        try:
            pk = int(body.get('pk'))
        except (TypeError, ValueError):
            return JsonResponse({'error': 'Plazo fijo inválido.'}, status=400)
        pf = get_object_or_404(PlazoFijo, pk=pk)
        with transaction.atomic():
            pf.delete()
        return JsonResponse({'ok': True})
