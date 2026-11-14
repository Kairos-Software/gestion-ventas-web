"""
El costo que se precarga al agregar un producto a una compra no tiene que
cambiar el costo del producto si nadie lo toca.

Antes, Nueva compra precargaba Producto.costo_actual tal cual. En un
Responsable Inscripto ese costo está guardado SIN IVA, pero con el check
"los costos ya incluyen IVA" marcado (el default) se le volvía a sacar el
IVA al confirmar: 1000 → 826,45 → 683,01 → … en cada compra.

El test ejecuta el costo_iva.js real (con Node) y le pasa lo que precarga a
_costo_para_lote, la función real que decide el costo del lote al
confirmar: para cualquier comprobante / alícuota / check / condición de
IVA de la empresa, tiene que volver exactamente el costo de partida.
"""
import json
import shutil
import subprocess
from decimal import Decimal
from pathlib import Path
from unittest import skipUnless

from django.conf import settings
from django.test import TestCase

from compras.models import Compra, ItemCompra, _costo_para_lote
from core.models import CondicionIVA, DatosEmpresa

JS = Path(settings.BASE_DIR) / 'compras' / 'static' / 'compras' / 'js' / 'costo_iva.js'
NODE = shutil.which('node')

COSTOS = ['1000', '826.4463', '683.0135', '1234.5678', '12.35', '0.0137',
          '99999.9999', '3.3333', '250', '0.01']
ALICUOTAS = ['21', '10.5', '27', '0']


def _precargas_js(casos):
    script = (
        'global.window = {};\n'
        + JS.read_text(encoding='utf-8')
        + "\nconst casos = JSON.parse(require('fs').readFileSync(0, 'utf8'));"
        + '\nprocess.stdout.write(JSON.stringify('
        + 'casos.map(c => window.KaiCostoIva.precarga(c.costo, c.cfg))));'
    )
    salida = subprocess.run([NODE, '-e', script], input=json.dumps(casos),
                            capture_output=True, text=True, check=True, timeout=60)
    return json.loads(salida.stdout)


@skipUnless(NODE, 'Hace falta Node.js para ejecutar compras/static/compras/js/costo_iva.js')
class PrecargaCostoIvaTests(TestCase):

    def _verificar(self, condicion):
        empresa = DatosEmpresa.get_solo()
        empresa.condicion_iva = condicion
        empresa.save()
        recupera = condicion == CondicionIVA.RESPONSABLE_INSCRIPTO

        casos = []
        for costo in COSTOS:
            for tipo in ('factura', 'remito', 'presupuesto'):
                for alic in ALICUOTAS:
                    for incluido in (True, False):
                        casos.append({'costo': costo, 'tipo': tipo, 'alic': alic, 'incluido': incluido,
                                      'cfg': {'discrimina': tipo == 'factura', 'alicuota': alic,
                                              'ivaIncluido': incluido, 'recuperaIva': recupera}})
        precargas = _precargas_js(casos)

        errores = []
        for caso, precarga in zip(casos, precargas):
            compra = Compra(tipo_documento=caso['tipo'],
                            alicuota_iva=caso['alic'] if caso['tipo'] == 'factura' else '',
                            iva_incluido=caso['incluido'])
            # Igual que el server al recibir el carrito: Decimal(str(número)).
            item = ItemCompra(compra=compra, costo_unitario=Decimal(str(precarga)))
            # Única excepción: empresa que NO recupera IVA + factura con IVA
            # aparte (check desmarcado). Se guarda bruto = neto × alícuota
            # redondeado a 4 decimales, y para algunos costos ningún neto de
            # 4 decimales da exacto (ej. 3,3333 al 27%): ahí se acepta la
            # diferencia mínima posible, $0,0001.
            tolerancia = (Decimal('0.0001')
                          if (not recupera and caso['tipo'] == 'factura'
                              and caso['alic'] != '0' and not caso['incluido'])
                          else Decimal('0'))
            if abs(_costo_para_lote(item) - Decimal(caso['costo'])) > tolerancia:
                errores.append(f"{caso['tipo']} {caso['alic']}% incluido={caso['incluido']}: "
                               f"costo {caso['costo']} → precarga {precarga} → "
                               f"queda {_costo_para_lote(item)}")
        self.assertEqual(errores, [])

    def test_responsable_inscripto(self):
        self._verificar(CondicionIVA.RESPONSABLE_INSCRIPTO)

    def test_monotributista(self):
        self._verificar(CondicionIVA.MONOTRIBUTISTA)

    def test_responsable_inscripto_con_check_marcado_precarga_con_iva(self):
        """El caso del bug, con números: costo guardado 826,4463 (sin IVA)
        → se precarga 1000 (lo que dice la factura), no 826,4463."""
        precarga = _precargas_js([{'costo': '826.4463', 'cfg': {
            'discrimina': True, 'alicuota': '21', 'ivaIncluido': True, 'recuperaIva': True}}])
        self.assertEqual(precarga, [1000])
