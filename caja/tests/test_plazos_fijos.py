import json
from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone

from caja.models import (
    CuentaCaja, MovimientoCaja, OrigenMovimiento, PlazoFijo, EstadoPlazoFijo,
    TipoCaja, TipoCuenta, TipoMovimientoCaja,
    acreditar_plazos_fijos_vencidos, calcular_interes_plazo_fijo,
)
from core.models import Rol
from core.services_estadisticas.caja import situacion_financiera


def _cuenta(nombre, **extra):
    datos = dict(nombre=nombre, caja=TipoCaja.GRANDE, tipo=TipoCuenta.OTRA,
                 moneda='ARS', titular='Negocio')
    datos.update(extra)
    return CuentaCaja.objects.create(**datos)


def _movs(pf):
    return MovimientoCaja.objects.filter(
        origen=OrigenMovimiento.PLAZO_FIJO, origen_app='caja', origen_id=pf.pk,
    )


class PlazoFijoModeloTests(TestCase):
    """El caso que describió el dueño: invertir desde Naranja X, que la
    plata deje de estar disponible y vuelva sola al vencer con intereses."""

    def setUp(self):
        self.naranja = _cuenta('Naranja X')
        self.hoy = date(2026, 11, 14)
        MovimientoCaja.objects.create(
            caja=TipoCaja.GRANDE, cuenta=self.naranja,
            concepto_id=self._concepto().pk, tipo=TipoMovimientoCaja.INGRESO,
            monto=Decimal('5000'), moneda='ARS', fecha=self.hoy - timedelta(days=10),
        )

    def _concepto(self):
        from caja.models import ConceptoMovimiento
        return ConceptoMovimiento.objects.get_or_create(nombre='Saldo inicial')[0]

    def _constituir(self, **extra):
        datos = dict(cuenta_origen_pk=self.naranja.pk, monto=Decimal('1000'),
                     tna=Decimal('10'), dias=30, fecha_constitucion=self.hoy, hoy=self.hoy)
        datos.update(extra)
        return PlazoFijo.constituir(**datos)

    def test_interes_es_tna_prorrateada_por_dias_sobre_365(self):
        # 1000 × 10% × 30/365 = 8,219… → 8,22 (no 100: la tasa es anual)
        self.assertEqual(calcular_interes_plazo_fijo(Decimal('1000'), Decimal('10'), 30), Decimal('8.22'))
        self.assertEqual(calcular_interes_plazo_fijo(Decimal('1000000'), Decimal('32.5'), 365), Decimal('325000.00'))

    def test_constituir_descuenta_de_la_cuenta_y_queda_vigente(self):
        pf = self._constituir()
        self.assertEqual(pf.estado, EstadoPlazoFijo.VIGENTE)
        self.assertEqual(pf.fecha_vencimiento, date(2026, 12, 14))
        self.assertEqual(pf.monto_a_cobrar, Decimal('1008.22'))
        self.assertEqual(self.naranja.saldo, Decimal('4000'))
        egreso = _movs(pf).get()
        self.assertEqual((egreso.tipo, egreso.monto, egreso.fecha),
                         (TipoMovimientoCaja.EGRESO, Decimal('1000'), self.hoy))

    def test_no_se_acredita_antes_del_vencimiento(self):
        pf = self._constituir()
        self.assertEqual(acreditar_plazos_fijos_vencidos(hoy=date(2026, 12, 13)), [])
        pf.refresh_from_db()
        self.assertEqual(pf.estado, EstadoPlazoFijo.VIGENTE)
        self.assertEqual(self.naranja.saldo, Decimal('4000'))

    def test_al_vencer_vuelve_capital_mas_intereses_una_sola_vez(self):
        pf = self._constituir()
        acreditados = acreditar_plazos_fijos_vencidos(hoy=date(2026, 12, 14))
        self.assertEqual([p.pk for p in acreditados], [pf.pk])
        # Segunda pasada (otra pantalla, el pase diario): no duplica nada.
        self.assertEqual(acreditar_plazos_fijos_vencidos(hoy=date(2026, 12, 20)), [])

        pf.refresh_from_db()
        self.assertEqual(pf.estado, EstadoPlazoFijo.COBRADO)
        self.assertEqual(self.naranja.saldo, Decimal('5008.22'))
        ingresos = _movs(pf).filter(tipo=TipoMovimientoCaja.INGRESO).order_by('-monto')
        self.assertEqual([m.monto for m in ingresos], [Decimal('1000'), Decimal('8.22')])
        # Fechados el día del vencimiento, no el día en que se abrió el sistema.
        self.assertEqual({m.fecha for m in ingresos}, {date(2026, 12, 14)})
        self.assertEqual(
            {m.concepto.nombre for m in ingresos},
            {'Plazo fijo (devolución de capital)', 'Intereses de plazo fijo'},
        )

    def test_acredita_en_otra_cuenta_si_se_eligio(self):
        galicia = _cuenta('Banco Galicia', tipo=TipoCuenta.BANCO)
        pf = self._constituir(cuenta_acreditacion_pk=galicia.pk)
        acreditar_plazos_fijos_vencidos(hoy=pf.fecha_vencimiento)
        self.assertEqual(self.naranja.saldo, Decimal('4000'))
        self.assertEqual(galicia.saldo, Decimal('1008.22'))

    def test_cargar_uno_viejo_ya_vencido_lo_cobra_en_el_acto(self):
        pf = self._constituir(fecha_constitucion=date(2026, 9, 1), dias=30)
        self.assertEqual(pf.estado, EstadoPlazoFijo.COBRADO)
        self.assertEqual(_movs(pf).count(), 3)
        self.assertEqual(self.naranja.saldo, Decimal('5008.22'))

    def test_eliminar_revierte_todos_sus_movimientos(self):
        vigente = self._constituir()
        cobrado = self._constituir(fecha_constitucion=date(2026, 9, 1))
        # 5000 − 1000 (vigente, inmovilizado) − 1000 + 1008,22 (el ya cobrado)
        self.assertEqual(self.naranja.saldo, Decimal('4008.22'))

        vigente.delete()
        cobrado.delete()

        self.assertFalse(PlazoFijo.objects.exists())
        self.assertFalse(MovimientoCaja.objects.filter(origen=OrigenMovimiento.PLAZO_FIJO).exists())
        self.assertEqual(self.naranja.saldo, Decimal('5000'))

    def test_rechaza_tarjeta_de_credito_y_efectivo(self):
        visa = _cuenta('Visa Galicia', es_credito=True)
        efectivo = _cuenta('Efectivo', tipo=TipoCuenta.EFECTIVO, titular='')
        for cuenta in (visa, efectivo):
            with self.assertRaisesMessage(ValueError, 'no se puede con tarjeta de crédito ni con efectivo'):
                self._constituir(cuenta_origen_pk=cuenta.pk)
        self.assertFalse(PlazoFijo.objects.exists())

    def test_validaciones_de_datos(self):
        dolares = _cuenta('Banco USD', tipo=TipoCuenta.BANCO, moneda='USD')
        casos = [
            ({'cuenta_acreditacion_pk': dolares.pk}, 'misma moneda'),
            ({'monto': Decimal('0')}, 'mayor a cero'),
            ({'tna': Decimal('0')}, 'TNA'),
            ({'tna': Decimal('1500')}, 'no puede superar'),
            ({'dias': 0}, 'al menos 1 día'),
            ({'dias': 5000}, '10 años'),
            ({'fecha_constitucion': date(2026, 11, 15)}, 'no puede ser futura'),
        ]
        for extra, mensaje in casos:
            with self.subTest(extra=extra), self.assertRaisesMessage(ValueError, mensaje):
                self._constituir(**extra)
        self.assertFalse(MovimientoCaja.objects.filter(origen=OrigenMovimiento.PLAZO_FIJO).exists())

    def test_situacion_financiera_cuenta_lo_invertido_en_la_posicion_neta(self):
        antes = situacion_financiera()['por_moneda'][0]['neto']
        self._constituir()
        despues = situacion_financiera()['por_moneda'][0]
        self.assertEqual(despues['saldo'], Decimal('4000'))
        self.assertEqual(despues['plazos_fijos'], Decimal('1008.22'))
        self.assertEqual(despues['neto'], antes + Decimal('8.22'))


class PlazoFijoEndpointsTests(TestCase):
    def setUp(self):
        self.naranja = _cuenta('Naranja X')
        self.usuario = get_user_model().objects.create_user('caja', password='x')
        self.client.force_login(self.usuario)

    def _dar(self, *permisos):
        rol = Rol.objects.create(nombre=f'rol-{len(permisos)}-{"-".join(permisos)}'[:50])
        rol.set_permisos(permisos)
        self.usuario.rol = rol
        self.usuario.save()

    def _crear(self, **extra):
        datos = {'cuenta_origen_pk': self.naranja.pk, 'monto': '1000', 'tna': '10',
                 'dias': 30, 'fecha_constitucion': timezone.localdate().isoformat()}
        datos.update(extra)
        return self.client.post(reverse('caja:plazo_fijo_crear'), json.dumps(datos),
                                content_type='application/json')

    def test_sin_permisos_no_ve_ni_crea_ni_elimina(self):
        self.assertEqual(self.client.get(reverse('caja:plazos_fijos_listar')).status_code, 403)
        self.assertEqual(self._crear().status_code, 403)
        resp = self.client.post(reverse('caja:plazo_fijo_eliminar'), json.dumps({'pk': 1}),
                                content_type='application/json')
        self.assertEqual(resp.status_code, 403)
        self.assertFalse(PlazoFijo.objects.exists())

    def test_solo_ver_no_puede_crear(self):
        self._dar('ver_inversiones')
        self.assertEqual(self.client.get(reverse('caja:plazos_fijos_listar')).status_code, 200)
        self.assertEqual(self._crear().status_code, 403)
        html = self.client.get(reverse('caja:inversiones')).content.decode()
        self.assertNotIn('id="btnNuevoPlazoFijo"', html)

    def test_crear_listar_y_eliminar(self):
        self._dar('ver_inversiones', 'crear_inversiones', 'eliminar_inversiones')
        resp = self._crear(tna='10,5')  # coma decimal, como se escribe acá
        self.assertEqual(resp.status_code, 200, resp.content)
        pk = resp.json()['pk']
        self.assertEqual(PlazoFijo.objects.get(pk=pk).tna, Decimal('10.5'))

        data = self.client.get(reverse('caja:plazos_fijos_listar')).json()
        self.assertEqual([r['pk'] for r in data['results']], [pk])
        self.assertEqual(data['resumen'][0]['invertido'], '1000.00')

        resp = self.client.post(reverse('caja:plazo_fijo_eliminar'), json.dumps({'pk': pk}),
                                content_type='application/json')
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(MovimientoCaja.objects.filter(origen=OrigenMovimiento.PLAZO_FIJO).exists())

    def test_error_de_validacion_vuelve_como_400_con_mensaje(self):
        self._dar('ver_inversiones', 'crear_inversiones')
        resp = self._crear(dias='abc')
        self.assertEqual(resp.status_code, 400)
        self.assertIn('plazo', resp.json()['error'])
