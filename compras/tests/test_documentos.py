"""
Comprobantes adjuntos a compras (foto o PDF de la factura/ticket del
proveedor): validación y compresión al subir, permisos, que el archivo se
borre del disco al quitarlo o al eliminar la compra, y que el historial y
la edición desde el carrito los muestren.
"""
import io
import json
import os
import shutil
import tempfile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from PIL import Image, ImageDraw

from compras.models import Compra, CompraDocumento, EstadoCompra
from core.models import Rol


def _foto(nombre='ticket.jpg', tamano=(1800, 3200)):
    """Foto "de celular" más grande que el lado máximo (2400 px)."""
    img = Image.new('RGB', tamano, 'white')
    dibujo = ImageDraw.Draw(img)
    for y in range(100, tamano[1], 120):
        dibujo.line([(80, y), (tamano[0] - 80, y)], fill='black', width=6)
    buf = io.BytesIO()
    img.save(buf, 'JPEG', quality=95)
    return SimpleUploadedFile(nombre, buf.getvalue(), content_type='image/jpeg')


def _pdf(nombre='factura.pdf', contenido=b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'):
    return SimpleUploadedFile(nombre, contenido, content_type='application/pdf')


class CompraDocumentoTests(TestCase):

    def setUp(self):
        # Carpeta de archivos propia por test (la numeración CMP-xxxxx se
        # repite entre tests porque la base se revierte).
        media = tempfile.mkdtemp(prefix='kai_media_docs_compra_')
        self.addCleanup(shutil.rmtree, media, ignore_errors=True)
        ajuste = override_settings(MEDIA_ROOT=media)
        ajuste.enable()
        self.addCleanup(ajuste.disable)
        self.usuario = get_user_model().objects.create_user('compras', password='x')
        self.client.force_login(self.usuario)
        self.compra = Compra.objects.create(
            fecha=timezone.localdate(), estado=EstadoCompra.CONFIRMADA,
            tipo_documento='factura', creado_por=self.usuario,
        )

    def _dar(self, *permisos):
        rol, _ = Rol.objects.get_or_create(nombre=f'rol-{"-".join(permisos) or "nada"}'[:50])
        rol.set_permisos(permisos)
        self.usuario.rol = rol
        self.usuario.save()

    def _subir(self, archivo, **extra):
        datos = {'compra_pk': self.compra.pk, 'archivo': archivo, 'tipo': 'factura'}
        datos.update(extra)
        return self.client.post(reverse('compras:documento_subir'), datos)

    def _quitar(self, pk):
        return self.client.post(reverse('compras:documento_eliminar'), json.dumps({'pk': pk}),
                                content_type='application/json')

    # ── Subida ──────────────────────────────────────────────────────
    def test_foto_se_achica_y_queda_guardada_en_la_compra(self):
        self._dar('crear_compras')
        resp = self._subir(_foto())
        self.assertEqual(resp.status_code, 200, resp.content)
        doc = CompraDocumento.objects.get(compra=self.compra)
        self.assertEqual(resp.json()['documento']['pk'], doc.pk)
        self.assertEqual(resp.json()['documento']['tipo_label'], 'Factura')
        self.assertTrue(resp.json()['documento']['es_imagen'])
        self.assertTrue(os.path.isfile(doc.archivo.path))
        with Image.open(doc.archivo.path) as guardada:
            self.assertEqual(max(guardada.size), 2400)   # 3200 → 2400, proporción intacta
            self.assertEqual(guardada.size, (1350, 2400))

    def test_pdf_valido_se_guarda_y_uno_falso_no(self):
        self._dar('crear_compras')
        self.assertEqual(self._subir(_pdf()).status_code, 200)
        resp = self._subir(_pdf('trucho.pdf', b'MZ\x90\x00 esto es un ejecutable'))
        self.assertEqual(resp.status_code, 400)
        self.assertIn('no es un PDF', resp.json()['error'])
        self.assertEqual(CompraDocumento.objects.count(), 1)

    def test_rechaza_lo_que_no_es_foto_ni_pdf(self):
        self._dar('crear_compras')
        corrupta = SimpleUploadedFile('foto.jpg', b'esto no es una imagen', content_type='image/jpeg')
        resp = self._subir(corrupta)
        self.assertEqual(resp.status_code, 400)
        self.assertIn('no se pudo abrir', resp.json()['error'])
        for nombre in ('programa.exe', 'foto.heic', 'pagina.html'):
            resp = self._subir(SimpleUploadedFile(nombre, b'x'))
            self.assertEqual(resp.status_code, 400, nombre)
        grande = _pdf('enorme.pdf', b'%PDF-1.4\n' + b'0' * (10 * 1024 * 1024))
        resp = self._subir(grande)
        self.assertEqual(resp.status_code, 400)
        self.assertIn('10 MB', resp.json()['error'])
        self.assertFalse(CompraDocumento.objects.exists())

    def test_datos_invalidos_responden_400_y_no_500(self):
        self._dar('crear_compras')
        self.assertEqual(self._subir(_pdf(), tipo='cualquiera').status_code, 400)
        self.assertEqual(self._subir(_pdf(), compra_pk='abc').status_code, 400)
        self.assertEqual(self._subir(_pdf(), compra_pk=999999).status_code, 404)
        self.assertEqual(self.client.post(reverse('compras:documento_eliminar'), 'no-json',
                                          content_type='application/json').status_code, 400)
        self.assertEqual(self._quitar('abc').status_code, 400)
        self.assertFalse(CompraDocumento.objects.exists())

    # ── Permisos ────────────────────────────────────────────────────
    def test_permisos(self):
        self._dar('ver_compras')
        self.assertEqual(self._subir(_pdf()).status_code, 403)
        # Quien puede editar compras adjunta desde el historial aunque no cree compras.
        self._dar('ver_compras', 'editar_compras')
        resp = self._subir(_pdf())
        self.assertEqual(resp.status_code, 200)
        pk = resp.json()['documento']['pk']
        self._dar('ver_compras')
        self.assertEqual(self._quitar(pk).status_code, 403)
        self.assertTrue(CompraDocumento.objects.filter(pk=pk).exists())

    # ── El archivo no queda huérfano en el disco ────────────────────
    def test_quitar_borra_el_archivo_del_disco(self):
        self._dar('crear_compras')
        pk = self._subir(_foto()).json()['documento']['pk']
        ruta = CompraDocumento.objects.get(pk=pk).archivo.path
        with self.captureOnCommitCallbacks(execute=True):
            resp = self._quitar(pk)
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(CompraDocumento.objects.filter(pk=pk).exists())
        self.assertFalse(os.path.exists(ruta))

    def test_eliminar_la_compra_borra_sus_archivos(self):
        self._dar('crear_compras')
        self.compra.estado = EstadoCompra.ANULADA
        self.compra.save()
        rutas = []
        for archivo in (_foto(), _pdf()):
            pk = self._subir(archivo).json()['documento']['pk']
            rutas.append(CompraDocumento.objects.get(pk=pk).archivo.path)
        with self.captureOnCommitCallbacks(execute=True):
            self.compra.delete()
        self.assertFalse(CompraDocumento.objects.exists())
        for ruta in rutas:
            self.assertFalse(os.path.exists(ruta), ruta)

    # ── Historial y edición ─────────────────────────────────────────
    def test_historial_lista_los_adjuntos_y_si_se_puede_adjuntar(self):
        self._dar('ver_compras', 'crear_compras')
        self._subir(_pdf())
        fila = self.client.get(reverse('compras:listar_compras')).json()['results'][0]
        self.assertTrue(fila['puede_adjuntar'])
        self.assertEqual(fila['tipo_doc_sugerido'], 'factura')
        self.assertEqual([d['nombre'] for d in fila['documentos']], ['factura.pdf'])
        html = self.client.get(reverse('compras:historial_compras')).content.decode()
        self.assertIn(reverse('compras:documento_subir'), html)

        self._dar('ver_compras')
        fila = self.client.get(reverse('compras:listar_compras')).json()['results'][0]
        self.assertFalse(fila['puede_adjuntar'])
        self.assertEqual(len(fila['documentos']), 1)   # verlos sí puede

    def test_editar_desde_el_carrito_muestra_los_adjuntos_que_ya_tenia(self):
        self._dar('crear_compras')
        self._subir(_pdf())
        self.compra.estado = EstadoCompra.BORRADOR
        self.compra.save()
        resp = self.client.get(reverse('compras:nueva_compra'), {'editar': self.compra.pk})
        self.assertEqual(resp.status_code, 200)
        docs = resp.context['edit_prefill']['documentos']
        self.assertEqual([d['nombre'] for d in docs], ['factura.pdf'])
        self.assertIn('id="cmpAdjInput"', resp.content.decode())
