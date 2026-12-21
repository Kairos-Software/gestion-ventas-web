import json
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch

from django.test import RequestFactory, TestCase
from django.urls import reverse

from productos.models import CategoriaProducto

from .models import (
    BannerCatalogo, ColeccionImprentaCatalogo, ConfiguracionCatalogo, GondolaAlmacenCatalogo, PlantillaCatalogo,
    SeleccionEditorialCatalogo, TileDestacadoCatalogo,
)
from .personalizacion import limpiar_atrio, limpiar_estuche, limpiar_plato, limpiar_revista
from .templatetags.catalogo_formato import precio, precio_dato
from .templatetags.catalogo_imprenta import laminas
from .templatetags.catalogo_ronda import borde, mesas
from .tintas import PALETAS, PALETAS_ATRIO, PALETAS_ESTUCHE, PALETAS_RONDA, a_rgb, contraste, estuche, mesa, muros, tintas
from .views_config import (
    CatalogoBannerGuardarAjax,
    CatalogoColeccionImprentaEliminarAjax,
    CatalogoColeccionImprentaGuardarAjax,
    CatalogoConfigGuardarAjax,
    CatalogoConfigTonosAjax,
    CatalogoGondolaAlmacenEliminarAjax,
    CatalogoGondolaAlmacenGuardarAjax,
    CatalogoSeleccionEditorialGuardarAjax,
    CatalogoTileGuardarAjax,
)


def entrar_al_sistema(test):
    """La vista previa de una plantilla sin publicar es solo para quien entró al sistema."""
    from django.contrib.auth import get_user_model
    test.client.force_login(get_user_model().objects.create_user('empleado'))


class GondolaAlmacenConfigTests(TestCase):
    def setUp(self):
        self.factory = RequestFactory()
        self.user = SimpleNamespace(is_authenticated=True)
        self.config = ConfiguracionCatalogo.get_solo()

    def _post(self, view, body):
        request = self.factory.post(
            '/catalogo/config/gondolas-almacen/',
            data=json.dumps(body),
            content_type='application/json',
        )
        request.user = self.user
        with patch('catalogo.views_config.chequear_permiso', return_value=True):
            return view.as_view()(request)

    def test_crea_y_edita_una_gondola(self):
        categoria = CategoriaProducto.objects.create(nombre='Limpieza')
        response = self._post(CatalogoGondolaAlmacenGuardarAjax, {
            'categoria': categoria.pk,
            'titulo': 'Todo para tu casa',
            'subtitulo': 'Reposición semanal',
        })
        self.assertEqual(response.status_code, 200)
        gondola = GondolaAlmacenCatalogo.objects.get()
        self.assertEqual(gondola.titulo, 'Todo para tu casa')

        response = self._post(CatalogoGondolaAlmacenGuardarAjax, {
            'pk': gondola.pk,
            'categoria': categoria.pk,
            'titulo': 'Limpieza del hogar',
        })
        self.assertEqual(response.status_code, 200)
        gondola.refresh_from_db()
        self.assertEqual(gondola.titulo, 'Limpieza del hogar')

    def test_impide_repetir_categoria_y_superar_tres_gondolas(self):
        categorias = [CategoriaProducto.objects.create(nombre=f'Categoría {i}') for i in range(4)]
        for categoria in categorias[:3]:
            response = self._post(CatalogoGondolaAlmacenGuardarAjax, {'categoria': categoria.pk})
            self.assertEqual(response.status_code, 200)

        repetida = self._post(CatalogoGondolaAlmacenGuardarAjax, {'categoria': categorias[0].pk})
        self.assertEqual(repetida.status_code, 400)
        excedida = self._post(CatalogoGondolaAlmacenGuardarAjax, {'categoria': categorias[3].pk})
        self.assertEqual(excedida.status_code, 400)

    def test_elimina_solo_la_gondola(self):
        categoria = CategoriaProducto.objects.create(nombre='Bebidas')
        gondola = GondolaAlmacenCatalogo.objects.create(
            configuracion=self.config,
            categoria=categoria,
        )
        response = self._post(CatalogoGondolaAlmacenEliminarAjax, {'pk': gondola.pk})
        self.assertEqual(response.status_code, 200)
        self.assertFalse(GondolaAlmacenCatalogo.objects.exists())
        self.assertTrue(CategoriaProducto.objects.filter(pk=categoria.pk).exists())

    def test_categoria_y_marca_no_cambian_de_tipo_al_editarlas(self):
        categoria = CategoriaProducto.objects.create(nombre='Instrumentos')
        tile = TileDestacadoCatalogo.objects.create(
            configuracion=self.config,
            tipo='categoria',
            categoria=categoria,
        )

        response = self._post(CatalogoTileGuardarAjax, {
            'pk': tile.pk,
            'tipo': 'marca',
            'categoria': categoria.pk,
            'marca': 'Marca que debe ignorarse',
            'etiqueta': 'Instrumentos destacados',
        })

        self.assertEqual(response.status_code, 200)
        tile.refresh_from_db()
        self.assertEqual(tile.tipo, 'categoria')
        self.assertEqual(tile.categoria, categoria)
        self.assertEqual(tile.marca, '')

    def test_banner_no_cambia_de_ubicacion_al_editarlo(self):
        banner = BannerCatalogo.objects.create(
            configuracion=self.config,
            posicion='antes_destacados',
            titulo='Oferta semanal',
        )

        response = self._post(CatalogoBannerGuardarAjax, {
            'pk': banner.pk,
            'posicion': 'debajo_hero',
            'titulo': 'Oferta actualizada',
        })

        self.assertEqual(response.status_code, 200)
        banner.refresh_from_db()
        self.assertEqual(banner.posicion, 'antes_destacados')
        self.assertEqual(banner.titulo, 'Oferta actualizada')


class PedidoEstadoSegunVentaTests(TestCase):
    """El pedido pasa a Vendido recién cuando su venta se confirma."""

    def setUp(self):
        from django.contrib.auth import get_user_model
        from .models import Pedido
        self.factory = RequestFactory()
        self.user = get_user_model().objects.create_user('vendedor', password='x')
        self.pedido = Pedido.objects.create(contacto_telefono='11 5555-0000')

    def _vender(self):
        from .views_pedidos import PedidoVenderAjax
        request = self.factory.post('/pedidos/1/vender/')
        request.user = self.user
        with patch('catalogo.views_pedidos.chequear_permiso', return_value=True):
            return json.loads(PedidoVenderAjax.as_view()(request, pk=self.pedido.pk).content)

    def test_tocar_vender_no_lo_marca_vendido(self):
        from .models import EstadoPedido
        data = self._vender()
        self.pedido.refresh_from_db()
        self.assertEqual(self.pedido.estado, EstadoPedido.PENDIENTE)
        self.assertIsNotNone(self.pedido.venta_id)
        self.assertIn(f'?editar={self.pedido.venta_id}', data['redirect'])
        # Tocar Vender otra vez reusa el mismo borrador.
        venta = self.pedido.venta_id
        self._vender()
        self.pedido.refresh_from_db()
        self.assertEqual(self.pedido.venta_id, venta)

    def test_confirmar_y_anular_la_venta_cambian_el_estado(self):
        from ventas.models import EstadoVenta
        from .models import EstadoPedido, marcar_pedidos_de_venta
        self._vender()
        self.pedido.refresh_from_db()
        venta = self.pedido.venta
        marcar_pedidos_de_venta(venta, confirmada=True)
        self.pedido.refresh_from_db()
        self.assertEqual(self.pedido.estado, EstadoPedido.VENDIDO)
        marcar_pedidos_de_venta(venta, confirmada=False)
        self.pedido.refresh_from_db()
        self.assertEqual(self.pedido.estado, EstadoPedido.PENDIENTE)

    def test_ver_venta_de_un_pedido_vendido_no_arma_otra_venta(self):
        from ventas.models import Venta
        from .models import marcar_pedidos_de_venta
        self._vender()
        self.pedido.refresh_from_db()
        marcar_pedidos_de_venta(self.pedido.venta, confirmada=True)
        antes = Venta.objects.count()
        data = self._vender()
        self.assertEqual(Venta.objects.count(), antes)
        self.assertIn(f'/detalle/{self.pedido.venta_id}/', data['redirect'])


class AvisoDePedidosTests(TestCase):
    """El timbre insiste hasta que el pedido se vende o se cancela."""

    def setUp(self):
        from django.contrib.auth import get_user_model
        self.client.force_login(get_user_model().objects.create_superuser('duenio', password='x'))

    def _esperan(self):
        return self.client.get('/pedidos/no-leidos/').json()

    def test_deja_de_avisar_al_vender_o_cancelar(self):
        from .models import Pedido
        uno, dos = (Pedido.objects.create(contacto_telefono='11 5555-000%d' % n) for n in (1, 2))
        self.client.get('/pedidos/lista/')                         # verlos no alcanza
        self.assertEqual(self._esperan(), {'no_leidos': 0, 'por_atender': 2, 'ultimo_pedido': dos.pk})
        self.client.post(f'/pedidos/{dos.pk}/vender/')
        self.assertEqual(self._esperan()['ultimo_pedido'], uno.pk)
        self.client.post(f'/pedidos/{uno.pk}/cambiar-estado/', json.dumps({'accion': 'descartar'}), 'application/json')
        self.assertEqual(self._esperan()['por_atender'], 0)

    def test_los_olvidados_de_hace_mucho_no_suenan(self):
        from datetime import timedelta
        from django.utils import timezone
        from .models import Pedido
        viejo = Pedido.objects.create(contacto_telefono='11 5555-0001')
        Pedido.objects.filter(pk=viejo.pk).update(fecha_alta=timezone.now() - timedelta(days=30))
        self.assertEqual(self._esperan()['por_atender'], 0)
        self.assertEqual(len(self.client.get('/pedidos/lista/').json()['resultados']), 1)


class PreciosDelCatalogoTests(TestCase):
    """Los precios se guardan con 4 decimales: no tienen que llegar así al visitante."""

    PLANTILLAS = PlantillaCatalogo.values

    def setUp(self):
        from productos.models import EstadoProducto, ModoPrecio, Producto
        entrar_al_sistema(self)
        self.categoria = CategoriaProducto.objects.create(nombre='Descartables')
        datos = dict(categoria=self.categoria, modo_precio=ModoPrecio.MANUAL,
                     estado=EstadoProducto.ACTIVO, publicado=True, stock_actual=Decimal('25'))
        self.producto = Producto.objects.create(nombre='Bandeja', precio_venta=Decimal('1284999.5'), **datos)
        self.con_variantes = Producto.objects.create(
            nombre='Remera', precio_venta=Decimal('18900'), gestiona_variantes=True, **datos)

    def test_filtros_de_precio(self):
        self.assertEqual(precio(Decimal('1100.0000')), '1.100')
        self.assertEqual(precio(Decimal('1284999.5000')), '1.284.999,50')
        self.assertEqual(precio(Decimal('0.9960')), '1')
        self.assertEqual(precio(None), '')
        self.assertEqual(precio_dato(Decimal('1284999.5000')), '1284999.5000')
        self.assertEqual(precio_dato(None), '')

    def test_todas_las_plantillas_muestran_el_precio_legible(self):
        for plantilla in self.PLANTILLAS:
            for url in (reverse('catalogo:home'), reverse('catalogo:producto_detalle', args=[self.producto.pk])):
                with self.subTest(plantilla=plantilla, url=url):
                    html = self.client.get(url, {'preview_plantilla': plantilla}).content.decode()
                    self.assertIn('$1.284.999,50', html)
                    self.assertIn('data-precio="1284999.5000"', html)
                    self.assertNotIn('1284999,5', html)

    def test_todas_las_plantillas_tienen_sus_tres_paginas(self):
        urls = (reverse('catalogo:home'), reverse('catalogo:producto_detalle', args=[self.con_variantes.pk]), reverse('catalogo:institucional'))
        usadas = {}
        for plantilla in self.PLANTILLAS:
            for url in urls:
                with self.subTest(plantilla=plantilla, url=url):
                    respuesta = self.client.get(url, {'preview_plantilla': plantilla})
                    self.assertEqual(respuesta.status_code, 200)
                    usadas.setdefault(respuesta.templates[0].name, []).append((plantilla, url))
        # Cada página de cada plantilla sale de su propio archivo: ninguna cae en el de Almacén.
        self.assertEqual(len(usadas), len(self.PLANTILLAS) * len(urls), usadas)

    def test_desde_todas_las_plantillas_se_puede_ingresar_al_sistema(self):
        urls = (reverse('catalogo:home'), reverse('catalogo:producto_detalle', args=[self.producto.pk]), reverse('catalogo:institucional'))
        for plantilla in self.PLANTILLAS:
            for url in urls:
                with self.subTest(plantilla=plantilla, url=url):
                    html = self.client.get(url, {'preview_plantilla': plantilla}).content.decode()
                    self.assertIn(f'href="{reverse("core:login")}"', html.partition('<main')[0])     # en el encabezado, sin bajar hasta el pie

    def test_un_producto_con_variantes_no_se_agrega_desde_la_lista(self):
        for plantilla in self.PLANTILLAS:
            with self.subTest(plantilla=plantilla):
                html = self.client.get(reverse('catalogo:home'), {'preview_plantilla': plantilla}).content.decode()
                self.assertIn(reverse('catalogo:producto_detalle', args=[self.con_variantes.pk]), html)
                self.assertNotIn(f'data-carrito-agregar="prod-{self.con_variantes.pk}"', html)

    def test_las_sugerencias_del_buscador_no_redondean(self):
        datos = self.client.get(reverse('catalogo:buscar_sugerencias'), {'q': 'Bandeja'}).json()
        self.assertEqual(datos['resultados'][0]['precio'], '$1.284.999,50')

    def test_las_sugerencias_muestran_el_precio_con_la_oferta(self):
        from django.utils import timezone
        from productos.models import AplicacionOferta, Oferta, TipoOferta
        hoy = timezone.localdate()
        Oferta.objects.create(nombre='Veinte menos', tipo=TipoOferta.PORCENTAJE, porcentaje=Decimal('20'),
                              aplicacion=AplicacionOferta.AUTOMATICA, fecha_inicio=hoy, fecha_fin=hoy)
        datos = self.client.get(reverse('catalogo:buscar_sugerencias'), {'q': 'Bandeja'}).json()
        self.assertEqual(datos['resultados'][0]['precio'], '$1.027.999,60')
        self.assertContains(self.client.get(reverse('catalogo:home'), {'preview_plantilla': 'imprenta'}), '$1.027.999,60')


class PlantillaImprentaTests(TestCase):
    def setUp(self):
        entrar_al_sistema(self)

    def test_no_cambia_el_catalogo_de_quien_no_la_elige(self):
        url, plantilla = reverse('catalogo:home'), 'catalogo/plantillas/imprenta/home.html'
        self.assertTemplateNotUsed(self.client.get(url), plantilla)
        self.assertTemplateUsed(self.client.get(url, {'preview_plantilla': 'imprenta'}), plantilla)
        self.assertNotEqual(ConfiguracionCatalogo.get_solo().plantilla, 'imprenta')
        ConfiguracionCatalogo.objects.update(plantilla='imprenta')
        self.assertTemplateUsed(self.client.get(url), plantilla)

    def test_sin_productos_no_se_rompe(self):
        respuesta = self.client.get(reverse('catalogo:home'), {'preview_plantilla': 'imprenta'})
        self.assertContains(respuesta, 'Nada por acá')

    def test_cualquier_par_de_colores_se_puede_leer(self):
        pares = [(principal, secundario) for _, principal, secundario in PALETAS]
        pares += [('', ''), (None, None), ('#FFF2A0', '#FFE600'), ('#7C3AED', '#7C3AED'), ('#fff', '#fff'), ('#000', '#000'),
                  ('#888888', '#777777'), ('#12', 'no-es-color')]
        for principal, secundario in pares:
            with self.subTest(principal=principal, secundario=secundario):
                c = {k: a_rgb(v, v) for k, v in tintas(principal, secundario).items()}
                for texto, fondo in (('t1', 'papel'), ('sobre', 't2'), ('t2_papel', 'papel'), ('t2_t1', 't1'), ('boton_texto', 'boton')):
                    self.assertGreaterEqual(round(contraste(c[texto], c[fondo]), 2), 4.5, (texto, fondo))
                self.assertGreaterEqual(contraste(c['boton'], c['t2']), 3)
                self.assertGreaterEqual(contraste(c['t2_borde'], c['papel']), 3)   # el botón "Pedido" se ve en el encabezado

    def test_las_laminas_llevan_todos_los_productos_una_sola_vez(self):
        contexto = {'config_catalogo': ConfiguracionCatalogo.get_solo()}
        for cantidad, elegidos in [(c, e) for c in range(0, 25) for e in range(0, 4)]:
            productos = [SimpleNamespace(pk=n, nombre=f'Producto {n}', es_nuevo=False, destacado=n % 5 == 0, oferta_info=None,
                                         disponible_compra=True, imagenes=SimpleNamespace(all=lambda n=n: [n] if n % 7 else []), protagonista=n < elegidos)
                         for n in range(cantidad)]
            with self.subTest(cantidad=cantidad, elegidos=elegidos):
                hojas = [h for pliego in laminas(contexto, productos) for h in pliego]
                grandes = [h['pieza']['p'].pk for h in hojas if h['tipo'] == 'estrella']
                # Los que eligió el negocio abren, cada uno con su página y en el orden que les puso.
                self.assertEqual(grandes[:elegidos], list(range(min(elegidos, cantidad))))
                laminados = [x for h in hojas if h['tipo'] == 'lamina' for x in h['piezas']]
                self.assertEqual(sorted(grandes + [x['p'].pk for x in laminados]), list(range(cantidad)))
                self.assertEqual([h['folio'] for h in hojas], list(range(2, 2 + len(hojas))))
                for h in hojas:
                    if h['tipo'] == 'lamina':       # cada foto tiene su letra y la lista la explica
                        self.assertEqual([x['letra'] for x in h['cortes']], list('ABCDE')[:len(h['cortes'])])
                        self.assertEqual({x['p'].pk for x in h['cortes']}, {x['p'].pk for x in h['piezas'] if x['p'].imagenes.all()})


class PlantillaEstucheTests(TestCase):
    """Lo que va en el estuche de la portada y los colores de la caja (la plantilla que antes era Vidriera)."""

    def setUp(self):
        from productos.models import EstadoProducto, ModoPrecio, Producto, ProductoImagen
        entrar_al_sistema(self)
        self.categoria = CategoriaProducto.objects.create(nombre='Bebidas')
        self.productos = [Producto.objects.create(
            nombre=f'Gaseosa {n}', precio_venta=Decimal(100 + n), categoria=self.categoria, modo_precio=ModoPrecio.MANUAL,
            estado=EstadoProducto.ACTIVO, publicado=True, destacado=n > 2, stock_actual=Decimal('9')) for n in range(8)]
        for p in self.productos[:7]:      # el último no tiene foto
            ProductoImagen.objects.create(producto=p, imagen=f'productos/{p.pk}.jpg')
        self.config = ConfiguracionCatalogo.get_solo()

    def _home(self):
        respuesta = self.client.get(reverse('catalogo:home'), {'preview_plantilla': 'lumina'})
        self.assertEqual(respuesta.status_code, 200)
        return respuesta

    def test_sin_armarlo_lleva_seis_con_foto_y_empieza_por_lo_que_tenia_la_vidriera(self):
        self.config.directo_hero_producto1 = self.productos[1]
        self.config.save()
        pks = [x['p'].pk for x in self._home().context['estuche']]
        self.assertEqual(pks[0], self.productos[1].pk)
        self.assertEqual(len(set(pks)), 6)
        self.assertNotIn(self.productos[7].pk, pks)

    def test_lo_armado_va_en_ese_orden_con_su_foto_y_saltea_lo_que_ya_no_se_vende(self):
        a, b, c = self.productos[5], self.productos[1], self.productos[2]
        self.config.lumina_estuche = {'piezas': [{'producto': a.pk}, {'producto': b.pk}, {'producto': None, 'foto': 'catalogo/personal/propia.png'},
                                                 {'producto': c.pk, 'foto': 'catalogo/personal/otra.jpg'}], 'material': 'madera', 'grabado': 'Desde 1984'}
        self.config.save()
        b.publicado = False
        b.save()
        pagina = self._home()
        estuche = pagina.context['estuche']
        self.assertEqual([x['p'] for x in estuche], [a, None, c])
        self.assertEqual([x['foto'].rsplit('/', 1)[-1] for x in estuche[1:]], ['propia.png', 'otra.jpg'])
        self.assertContains(pagina, 'data-piezas="3"')
        self.assertContains(pagina, 'es-madera')
        self.assertContains(pagina, 'Desde 1984')

    def test_lo_que_no_se_entiende_queda_como_siempre(self):
        raro = limpiar_estuche({'piezas': 'x', 'material': 'oro', 'grabado': ' Casa   Norte ' * 9, 'precio': 'no'})
        self.assertEqual((raro['piezas'], raro['material'], raro['precio']), ([], 'cuero', True))
        self.assertLessEqual(len(raro['grabado']), 40)
        self.assertEqual(len(limpiar_estuche({'piezas': [{'producto': p.pk} for p in self.productos]})['piezas']), 6)

    def test_sin_productos_la_tapa_queda_cerrada(self):
        from productos.models import Producto
        Producto.objects.all().delete()
        pagina = self._home()
        self.assertEqual(pagina.context['estuche'], [])
        self.assertContains(pagina, 'Todavía no hay productos publicados')
        self.assertContains(pagina, 'data-piezas="0"')       # el CSS la deja cerrada, con el nombre grabado

    def test_cualquier_par_de_colores_se_puede_leer(self):
        pares = [p[1:] for p in PALETAS_ESTUCHE] + [('#FFFFFF', '#FFFFFF'), ('#000000', '#000000'), ('#777777', '#808080'),
                                                    ('#FFFF00', '#FFFFFF'), ('#1E3A5F', '#FF5A3C'), ('', ''), ('cualquiera', None)]
        for principal, secundario in pares:
            with self.subTest(principal=principal, secundario=secundario):
                c = {k: a_rgb(v, v) for k, v in estuche(principal, secundario).items()}
                for texto, fondo in (('sobre_caja', 'caja'), ('sobre_forro', 'forro'), ('texto', 'mesa'), ('suave', 'mesa'), ('marca', 'fondo'),
                                     ('boton_texto', 'boton'), ('boton', 'fondo'), ('sobre_cinta', 'cinta'), ('grabado_texto', 'grabado')):
                    self.assertGreaterEqual(round(contraste(c[texto], c[fondo]), 2), 4.5, (texto, fondo))
                # Lo grabado es siempre grande; la cinta y el forro, avisos sobre la tarjeta
                for texto, fondo in (('grabado', 'caja'), ('sello', 'forro'), ('cinta', 'tarjeta')):
                    self.assertGreaterEqual(round(contraste(c[texto], c[fondo]), 2), 3, (texto, fondo))


class PlantillaAtrioTests(TestCase):
    """El recorrido de la portada y los colores de los muros (la plantilla que antes era Editorial)."""

    def setUp(self):
        from productos.models import EstadoProducto, ProductoImagen, ModoPrecio, Producto
        self.categoria = CategoriaProducto.objects.create(nombre='Hogar')
        self.productos = [Producto.objects.create(
            nombre=f'Lámpara {n}', precio_venta=Decimal(100 + n), categoria=self.categoria, modo_precio=ModoPrecio.MANUAL,
            estado=EstadoProducto.ACTIVO, publicado=True, stock_actual=Decimal('9')) for n in range(6)]
        for p in self.productos[:5]:      # el último no tiene foto
            ProductoImagen.objects.create(producto=p, imagen=f'productos/{p.pk}.jpg')
        self.config = ConfiguracionCatalogo.get_solo()
        self.config.plantilla = 'editorial'
        self.config.save()

    def _espacios(self):
        respuesta = self.client.get(reverse('catalogo:home'))
        self.assertEqual(respuesta.status_code, 200)
        return respuesta.context['espacios']

    def test_sin_cargar_nada_se_arma_solo_con_productos_que_tienen_foto(self):
        pks = [e['p'].pk for e in self._espacios()]
        self.assertEqual(len(pks), 4)
        self.assertEqual(len(set(pks)), 4)
        self.assertNotIn(self.productos[5].pk, pks)

    def test_la_luz_y_si_pasa_sola_los_elige_el_negocio(self):
        pagina = self.client.get(reverse('catalogo:home')).content.decode()
        self.assertIn('data-hora="12"', pagina)
        self.assertIn('Pausar la portada', pagina)
        self.config.editorial_muros = {'luz': 'tarde', 'pasa': False}
        self.config.save()
        pagina = self.client.get(reverse('catalogo:home')).content.decode()
        self.assertIn('data-hora="90"', pagina)
        self.assertNotIn('Pausar la portada', pagina)
        self.assertEqual(limpiar_atrio({'luz': 'noche', 'pasa': 'no'})['luz'], 'manana')

    def test_usa_el_producto_elegido_y_los_espacios_del_negocio(self):
        self.config.editorial_portada_producto = self.productos[5]
        self.config.save()
        SeleccionEditorialCatalogo.objects.create(configuracion=self.config, tipo='categoria', categoria=self.categoria, titulo='Para leer de noche')
        espacios = self._espacios()
        self.assertEqual(espacios[0]['p'], self.productos[5])
        self.assertEqual([e['titulo'] for e in espacios[1:]], ['Para leer de noche'])

    def test_una_foto_propia_sin_producto_va_sin_precio(self):
        ConfiguracionCatalogo.objects.update(editorial_portada_imagen='catalogo/local.jpg')
        entrada = self._espacios()[0]
        self.assertIsNone(entrada['p'])
        self.assertIn('local.jpg', entrada['imagen_url'])

    def test_un_elegido_que_ya_no_se_vende_no_se_muestra(self):
        self.config.editorial_portada_producto = self.productos[0]
        self.config.save()
        self.productos[0].publicado = False
        self.productos[0].save()
        self.assertNotIn(self.productos[0], [e['p'] for e in self._espacios()])

    def test_sin_productos_no_se_rompe(self):
        from productos.models import Producto
        Producto.objects.all().delete()
        self.assertEqual(len(self._espacios()), 1)
        self.assertContains(self.client.get(reverse('catalogo:home')), 'Todavía no hay productos publicados')

    def test_los_muros_en_3d_se_pueden_apagar_y_el_carrusel_sigue(self):
        self.assertContains(self.client.get(reverse('catalogo:home')), 'data-tres=')
        ConfiguracionCatalogo.objects.update(editorial_recorrido_3d=False)
        pagina = self.client.get(reverse('catalogo:home'))
        self.assertNotContains(pagina, 'data-tres=')          # ni se descarga el dibujo 3D
        self.assertContains(pagina, 'data-camina>')
        self.assertContains(pagina, 'data-paso="1"')

    def test_cualquier_par_de_colores_se_puede_leer(self):
        pares = [p[1:] for p in PALETAS_ATRIO] + [('#FFFFFF', '#FFFFFF'), ('#000000', '#000000'), ('#777777', '#808080'), ('#888888', '#888888'),
                                                  ('#FFFF00', '#FFFFFF'), ('#1E3A5F', '#FF5A3C'), ('#C4583A', '#16263F'), ('', ''), ('cualquiera', None)]
        for principal, secundario in pares:
            with self.subTest(principal=principal, secundario=secundario):
                c = {k: a_rgb(v, v) for k, v in muros(principal, secundario).items()}
                for texto, fondo in (('sobre', 'muro'), ('sobre', 'muro_sombra'), ('sobre_acento', 'acento'), ('cta_texto', 'cta'), ('texto', 'cal'),
                                     ('texto', 'nicho'), ('suave', 'cal'), ('suave', 'nicho'), ('boton_texto', 'boton')):
                    self.assertGreaterEqual(round(contraste(c[texto], c[fondo]), 1), 4.5, (texto, fondo))
                self.assertGreaterEqual(contraste(c['cta'], c['muro']), 2)
                self.assertGreaterEqual(contraste(c['boton'], c['cal']), 3)


class PlantillaRondaTests(TestCase):
    """La mesa giratoria y los colores de la loza (la plantilla que antes era Kinetic)."""

    def setUp(self):
        from productos.models import EstadoProducto, ProductoImagen, ModoPrecio, Producto
        self.categoria = CategoriaProducto.objects.create(nombre='Cocina')
        self.productos = [Producto.objects.create(
            nombre=f'Cacerola {n}', precio_venta=Decimal(100 + n), categoria=self.categoria, modo_precio=ModoPrecio.MANUAL,
            estado=EstadoProducto.ACTIVO, publicado=True, stock_actual=Decimal('9')) for n in range(13)]
        for p in self.productos[:10]:      # los tres últimos no tienen foto
            ProductoImagen.objects.create(producto=p, imagen=f'productos/{p.pk}.jpg')
        self.config = ConfiguracionCatalogo.get_solo()
        self.config.plantilla = 'kinetic'
        self.config.save()

    def _home(self, **consulta):
        respuesta = self.client.get(reverse('catalogo:home'), consulta)
        self.assertEqual(respuesta.status_code, 200)
        return respuesta

    def test_en_la_mesa_hay_productos_con_foto_y_abre_el_elegido(self):
        self.config.kinetic_portada_producto = self.productos[7]
        self.config.save()
        def en_la_mesa_hay():
            return [lugar['p'] for lugar in self._home().context['ronda']]
        en_la_mesa = en_la_mesa_hay()
        self.assertEqual(en_la_mesa[0], self.productos[7])
        self.assertEqual(len({p.pk for p in en_la_mesa}), len(en_la_mesa))
        self.assertFalse({p.pk for p in en_la_mesa} & {p.pk for p in self.productos[10:]})
        self.productos[7].publicado = False
        self.productos[7].save()
        self.assertNotIn(self.productos[7], en_la_mesa_hay())

    def test_el_giro_en_3d_se_puede_apagar(self):
        self.assertContains(self._home(), ' data-mesa')
        ConfiguracionCatalogo.objects.update(kinetic_giro_3d=False)
        self.assertNotContains(self._home(), ' data-mesa')

    def test_sin_productos_no_se_rompe(self):
        from productos.models import Producto
        Producto.objects.all().delete()
        self.assertContains(self._home(), 'Todavía no hay productos publicados')

    def test_los_platos_grandes_no_dejan_huecos_ni_pierden_productos(self):
        for p in self.productos:
            p.oferta_info, p.es_nuevo = None, False      # lo que les agrega la vista
        for cuantos in range(1, 14):
            with self.subTest(cuantos=cuantos):
                tandas = [[t['centro']] * bool(t['centro']) + t['piezas'] for t in mesas(self.productos[:cuantos])]
                self.assertEqual(sorted(x['p'].pk for t in tandas for x in t), [p.pk for p in self.productos[:cuantos]])
                if cuantos > 1:
                    self.assertGreater(min(map(len, tandas)), 1, 'quedó un producto solo en la última fila')

    def test_lo_escrito_en_el_borde_cierra_la_vuelta(self):
        for texto in ('Sol', 'Casa Norte', 'DISTRIBUIDORA DEL LITORAL', 'Un nombre tan largo que no entra ni una sola vez en la vuelta entera de un plato', '', None):
            with self.subTest(texto=texto):
                b = borde(texto)
                self.assertGreater(float(b['cuerpo']), 0)
                self.assertLessEqual(float(b['cuerpo']), 4.6 * 1.15 + .01)
                self.assertTrue(b['texto'].startswith('·'))
        self.assertIn('20% menos', borde('-20%')['texto'])
        self.assertNotIn('-', borde('-20%')['texto'])

    def test_cualquier_par_de_colores_se_puede_leer(self):
        pares = [p[1:] for p in PALETAS_RONDA] + [('#FFFFFF', '#FFFFFF'), ('#000000', '#000000'), ('#777777', '#808080'), ('#888888', '#888888'),
                                                  ('#FFFF00', '#FFFFFF'), ('#408080', '#FFFFFF'), ('#C0C0FF', '#4040C0'), ('', ''), ('cualquiera', None)]
        for principal, secundario in pares:
            with self.subTest(principal=principal, secundario=secundario):
                c = {k: a_rgb(v, v) for k, v in mesa(principal, secundario).items() if k != 'mezcla'}
                for texto, fondo in (('sobre', 'fondo'), ('letra', 'plato'), ('cta_texto', 'cta'), ('texto', 'mantel'), ('texto', 'loza'),
                                     ('suave', 'mantel'), ('suave', 'loza'), ('boton_texto', 'boton')):
                    self.assertGreaterEqual(contraste(c[texto], c[fondo]), 4.5, (texto, fondo))
                self.assertGreaterEqual(contraste(c['loza'], c['mantel']), 1.1)      # el plato se despega de la página


class RecursosDelCatalogoTests(TestCase):
    """Las plantillas que no están en línea no trabajan, y una visita cuesta lo mismo con diez productos que con mil."""

    def setUp(self):
        from productos.models import EstadoProducto, ModoPrecio, Producto
        self.categorias = [CategoriaProducto.objects.create(nombre=n) for n in ('Hogar', 'Cocina', 'Vehículos')]
        self.datos = dict(modo_precio=ModoPrecio.MANUAL, estado=EstadoProducto.ACTIVO, publicado=True, stock_actual=Decimal('9'))
        self.Producto = Producto
        self._productos(6)

    def _productos(self, cuantos):
        self.productos = [self.Producto.objects.create(
            nombre=f'Producto {n}', precio_venta=Decimal(100 + n), categoria=(self.categorias + [None])[n % 4], **self.datos) for n in range(cuantos)]

    def _oferta(self, productos=(), categorias=(), **datos):
        from django.utils import timezone
        from productos.models import AplicacionOferta, Oferta, TipoOferta
        hoy = timezone.localdate()
        oferta = Oferta.objects.create(**{'nombre': 'Oferta', 'tipo': TipoOferta.PORCENTAJE, 'porcentaje': Decimal('10'),
                                          'aplicacion': AplicacionOferta.AUTOMATICA, 'fecha_inicio': hoy, 'fecha_fin': hoy, **datos})
        oferta.productos.set(productos)
        oferta.categorias.set(categorias)
        return oferta

    def test_al_publico_solo_se_le_muestra_la_plantilla_en_linea(self):
        for url in (reverse('catalogo:home'), reverse('catalogo:producto_detalle', args=[self.productos[0].pk]), reverse('catalogo:institucional')):
            with self.subTest(url=url):
                self.assertTemplateUsed(self.client.get(url, {'preview_plantilla': 'kinetic'}), self.client.get(url).templates[0].name)
        entrar_al_sistema(self)
        self.assertTemplateUsed(self.client.get(reverse('catalogo:home'), {'preview_plantilla': 'kinetic'}), 'catalogo/plantillas/kinetic/home.html')

    def test_el_alcance_de_las_ofertas_es_el_mismo_que_en_ventas(self):
        from productos.models import ofertas_vigentes_hoy
        from .views import _alcanza, _en_oferta, _info_oferta
        casos = {
            'todo': {}, 'un producto': {'productos': self.productos[:1]}, 'una categoría': {'categorias': self.categorias[:1]},
            'las dos cosas': {'productos': self.productos[3:4], 'categorias': self.categorias[1:2]},
            'manual': {'aplicacion': 'manual'}, 'por monto': {'tipo': 'umbral', 'monto_minimo': Decimal('1')},
        }
        for nombre, datos in casos.items():
            with self.subTest(nombre):
                oferta = self._oferta(**datos)
                ofertas = ofertas_vigentes_hoy()
                for p in self.productos:
                    self.assertEqual(_alcanza(ofertas[0], p), oferta.aplica_a_producto(p), p)
                self.assertEqual({p.pk for p in _en_oferta(self.Producto.objects.all(), ofertas)},
                                 {p.pk for p in self.productos if _info_oferta(p, ofertas)})
                oferta.delete()
        self.assertFalse(_en_oferta(self.Producto.objects.all(), []).exists())

    def test_mas_productos_no_son_mas_consultas(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        self._oferta(categorias=self.categorias)
        self._oferta(productos=self.productos[:2], nombre='Otra')
        self._productos(20)
        for plantilla in PlantillaCatalogo.values:
            ConfiguracionCatalogo.objects.update_or_create(pk=1, defaults={'plantilla': plantilla})
            for consulta in ({}, {'seccion': 'ofertas'}):
                with self.subTest(plantilla=plantilla, consulta=consulta):
                    cuentas = []
                    for _ in range(2):
                        self.client.get(reverse('catalogo:home'), consulta)
                        with CaptureQueriesContext(connection) as consultas:
                            self.client.get(reverse('catalogo:home'), consulta)
                        cuentas.append(len(consultas))
                        self._productos(30)
                    self.assertEqual(*cuentas)


class ArmadoPorElNegocioTests(TestCase):
    """El plato de Ronda y la revista de Imprenta muestran lo que eligió el negocio; lo que no está guardado no lo ve nadie más."""

    def setUp(self):
        from productos.models import EstadoProducto, ModoPrecio, Producto, ProductoImagen
        from django.contrib.auth import get_user_model
        self.productos = [Producto.objects.create(
            nombre=f'Silla {n}', precio_venta=Decimal(100 + n), modo_precio=ModoPrecio.MANUAL,
            estado=EstadoProducto.ACTIVO, publicado=True, stock_actual=Decimal('9')) for n in range(9)]
        for p in self.productos:
            ProductoImagen.objects.create(producto=p, imagen=f'productos/{p.pk}.jpg')
        self.duena = get_user_model().objects.create_superuser('duena', password='x')
        self.client.force_login(self.duena)

    def _mandar(self, nombre, **datos):
        return self.client.post(reverse(f'catalogo:{nombre}'), json.dumps(datos), content_type='application/json')

    def _plato(self, cliente=None, **consulta):
        return (cliente or self.client).get(reverse('catalogo:home'), consulta)

    def test_el_plato_lleva_lo_elegido_en_ese_orden_y_saltea_lo_que_ya_no_se_vende(self):
        a, b, c = self.productos[4], self.productos[1], self.productos[6]
        piezas = [{'producto': a.pk}, {'producto': b.pk}, {'producto': None, 'foto': 'catalogo/personal/propia.png'}, {'producto': c.pk}]
        self.assertEqual(self._mandar('config_guardar', plantilla='kinetic', kinetic_plato={'piezas': piezas, 'borde': 'Hecho a mano', 'material': 'madera'}).status_code, 200)
        b.publicado = False
        b.save()
        pagina = self._plato()
        self.assertEqual([x['p'] for x in pagina.context['ronda']], [a, None, c])
        self.assertContains(pagina, 'data-borde="Hecho a mano"')
        self.assertContains(pagina, 'data-material="madera"')

    def test_lo_que_no_se_entiende_queda_como_siempre(self):
        raro = {'piezas': [{'producto': 'x'}, 7, {'foto': '../../.env'}, {'foto': 'productos/otro.jpg'}], 'material': 'oro', 'giro': None,
                'secciones': {'productos': {'ver': False}, 'combos': {'ver': False, 'titulo': ' Para   llevar '}}}
        plato = limpiar_plato(raro)
        self.assertEqual((plato['piezas'], plato['material'], plato['giro']), ([], 'loza', 'normal'))
        self.assertTrue(plato['secciones']['productos']['ver'])
        self.assertEqual(plato['secciones']['combos'], {'ver': False, 'titulo': 'Para llevar', 'rotulo': 'Para llevar'})
        for nada in (None, [], 'x', {'paginas': 'x'}, {'paginas': [None, {'productos': 'x'}]}):
            with self.subTest(nada=nada):
                self.assertEqual(limpiar_revista(limpiar_revista(nada)), limpiar_revista(nada))
                limpiar_plato(nada)

    def test_el_borrador_lo_ve_solo_quien_edita_y_no_se_publica(self):
        self._mandar('config_guardar', plantilla='kinetic', kinetic_plato={'borde': 'Publicado'})
        self.assertEqual(self._mandar('config_borrador', plantilla='kinetic', kinetic_plato={'borde': 'Todavía no'}).status_code, 200)
        self.assertContains(self._plato(borrador=1), 'Todavía no')
        self.assertContains(self._plato(), 'data-borde="Publicado"')
        visita = self.client_class()
        self.assertContains(self._plato(visita, borrador=1), 'data-borde="Publicado"')
        self._mandar('config_guardar', plantilla='kinetic', kinetic_plato={'borde': 'Ahora sí'})
        self.assertContains(self._plato(borrador=1), 'Ahora sí')

    def test_las_secciones_apagadas_no_salen(self):
        for plantilla, campo, codigo, titulo in (('kinetic', 'kinetic_plato', 'pedido', 'Cómo se pide'), ('imprenta', 'imprenta_revista', 'pedido', 'Cómo se pide'),
                                                 ('lumina', 'lumina_estuche', 'pedido', 'Cómo se pide'), ('editorial', 'editorial_muros', 'pedido', 'Cómo se compra')):
            with self.subTest(plantilla=plantilla):
                self._mandar('config_guardar', plantilla=plantilla, **{campo: {'secciones': {codigo: {'titulo': 'Así se compra'}}}})
                self.assertContains(self._plato(), 'Así se compra')
                self._mandar('config_guardar', plantilla=plantilla, **{campo: {'secciones': {codigo: {'ver': False}}}})
                self.assertNotContains(self._plato(), titulo)

    def test_un_pedido_hecho_en_la_vista_previa_no_le_llega_a_nadie(self):
        from .models import Pedido
        pedido = json.dumps({'contacto_telefono': '3794000000', 'items': [{'producto_id': self.productos[0].pk, 'cantidad': 1}]})
        def pedir(desde):
            return self.client.post(reverse('catalogo:pedido_crear'), pedido, content_type='application/json', headers={'referer': 'http://testserver' + desde})
        self.assertEqual(pedir('/?borrador=1&preview_plantilla=kinetic').status_code, 400)
        self.assertEqual(Pedido.objects.count(), 0)
        self.assertEqual(pedir('/').status_code, 200)
        self.assertEqual(Pedido.objects.count(), 1)

    def test_la_ficha_de_un_producto_se_puede_ver_dentro_del_panel(self):
        pagina = self.client.get(reverse('catalogo:producto_detalle', args=[self.productos[0].pk]))
        self.assertEqual(pagina.headers['X-Frame-Options'], 'SAMEORIGIN')

    def test_al_abrir_el_panel_se_empieza_por_lo_publicado(self):
        self._mandar('config_guardar', plantilla='kinetic', kinetic_plato={'borde': 'Publicado'})
        self._mandar('config_borrador', plantilla='kinetic', kinetic_plato={'borde': 'A medias'}, empresa={'nombre_comercial': 'Otro nombre'})
        self.assertContains(self._plato(borrador=1), 'Otro nombre')
        panel = self.client.get(reverse('core:catalogo_online'))
        self.assertEqual(panel.context['armado']['plato']['borde'], 'Publicado')
        self.assertEqual(len(panel.context['productos_para_elegir']), len(self.productos))
        self.assertContains(self._plato(borrador=1), 'data-borde="Publicado"')

    def test_guardar_desde_el_catalogo_no_borra_los_datos_fiscales(self):
        from core.models import DatosEmpresa
        empresa = DatosEmpresa.get_solo()
        empresa.nombre_comercial, empresa.ingresos_brutos = 'Casa', '901-123456-7'
        empresa.fecha_inicio_actividades = '2001-05-04'
        empresa.save()
        url = reverse('core:empresa_guardar')
        self.assertEqual(self.client.post(url, json.dumps({'nombre_comercial': 'Casa Norte'}), content_type='application/json').status_code, 200)
        empresa.refresh_from_db()
        self.assertEqual((empresa.nombre_comercial, empresa.ingresos_brutos, str(empresa.fecha_inicio_actividades)), ('Casa Norte', '901-123456-7', '2001-05-04'))
        self.client.post(url, json.dumps({'nombre_comercial': 'Casa Norte', 'ingresos_brutos': '', 'fecha_inicio_actividades': ''}), content_type='application/json')
        empresa.refresh_from_db()
        self.assertEqual((empresa.ingresos_brutos, empresa.fecha_inicio_actividades), ('', None))

    def test_cada_version_de_un_archivo_tiene_su_direccion(self):
        """Tras subir una versión nueva, nadie se queda con el estilo viejo guardado en el navegador."""
        import re
        for plantilla in PlantillaCatalogo.values:
            with self.subTest(plantilla=plantilla):
                html = self._plato(preview_plantilla=plantilla).content.decode()
                archivos = re.findall(r'(?:href|src|data-[a-z]+)="(/static/[^"]+\.(?:css|js))(\?v=[0-9a-f]{8})?"', html)
                self.assertTrue(archivos)
                self.assertEqual([a for a, version in archivos if not version], [])


class PanelImprentaTests(TestCase):
    """Lo que se edita de Imprenta se guarda, se ve y no toca a las otras plantillas."""

    def setUp(self):
        from productos.models import EstadoProducto, ModoPrecio, Producto
        entrar_al_sistema(self)
        self.factory = RequestFactory()
        self.categoria = CategoriaProducto.objects.create(nombre='Bebidas')
        self.productos = [Producto.objects.create(
            nombre=f'Gaseosa {n:02d}', precio_venta=Decimal('100'), categoria=self.categoria, modo_precio=ModoPrecio.MANUAL,
            estado=EstadoProducto.ACTIVO, publicado=True, stock_actual=Decimal('9')) for n in range(15)]

    def _pedir(self, vista, body=None, permiso=True, consulta=None):
        if body is None:
            request = self.factory.get('/', consulta or {})
        else:
            request = self.factory.post('/', data=json.dumps(body), content_type='application/json')
        request.user = SimpleNamespace(is_authenticated=True)
        request.session = {}
        with patch('catalogo.views_config.chequear_permiso', return_value=permiso):
            respuesta = vista.as_view()(request)
        return respuesta.status_code, json.loads(respuesta.content)

    def _home(self, **consulta):
        return self.client.get(reverse('catalogo:home'), {'preview_plantilla': 'imprenta', **consulta})

    def test_guarda_lo_suyo_sin_tocar_los_colores_de_otras(self):
        estado, _ = self._pedir(CatalogoConfigGuardarAjax, {
            'plantilla': 'imprenta', 'color_marca_editorial': '#123456', 'color_marca_imprenta': '#FFD400',
            'color_marca_secundario_imprenta': '#1E3A8A', 'imprenta_revista_3d': False, 'imprenta_destacado1': self.productos[14].pk,
        })
        self.assertEqual(estado, 200)
        config = ConfiguracionCatalogo.get_solo()
        self.assertEqual((config.plantilla, config.color_marca_imprenta, config.color_marca_editorial), ('imprenta', '#FFD400', '#123456'))
        self.assertFalse(config.imprenta_revista_3d)
        html = self._home().content.decode()
        self.assertIn('--t2:#FFD400', html)
        self.assertNotIn('data-revista', html)

    def test_un_panel_viejo_que_no_manda_sus_datos_no_los_borra(self):
        config = ConfiguracionCatalogo.get_solo()
        config.color_marca_imprenta, config.imprenta_revista_3d, config.imprenta_tapa_producto = '#FFD400', False, self.productos[0]
        config.save()
        self.assertEqual(self._pedir(CatalogoConfigGuardarAjax, {'plantilla': 'bento'})[0], 200)
        config = ConfiguracionCatalogo.get_solo()
        self.assertEqual((config.color_marca_imprenta, config.imprenta_revista_3d, config.imprenta_tapa_producto), ('#FFD400', False, self.productos[0]))

    def test_rechaza_datos_invalidos_y_a_quien_no_tiene_permiso(self):
        self.productos[0].publicado = False
        self.productos[0].save()
        for malo in ({'color_marca_imprenta': 'red;}'}, {'color_marca_secundario_imprenta': '#12'}, {'imprenta_destacado2': self.productos[0].pk}):
            with self.subTest(malo=malo):
                self.assertEqual(self._pedir(CatalogoConfigGuardarAjax, {'plantilla': 'imprenta', **malo})[0], 400)
        self.assertEqual(ConfiguracionCatalogo.get_solo().plantilla, 'almacen')
        self.assertEqual(self._pedir(CatalogoConfigTonosAjax, permiso=False)[0], 403)
        self.assertEqual(self._pedir(CatalogoColeccionImprentaGuardarAjax, {'categoria': self.categoria.pk}, permiso=False)[0], 403)

    def test_los_tonos_de_prueba_son_los_que_va_a_mostrar_el_catalogo(self):
        _, tonos = self._pedir(CatalogoConfigTonosAjax, consulta={'principal': '#FFD400', 'secundario': '#1E3A8A'})
        self.assertEqual(tonos, tintas('#FFD400', '#1E3A8A'))
        _, tonos = self._pedir(CatalogoConfigTonosAjax, consulta={'plantilla': 'lumina', 'principal': '#FFD400', 'secundario': '#1E3A8A'})
        self.assertEqual(tonos, estuche('#FFD400', '#1E3A8A'))
        _, tonos = self._pedir(CatalogoConfigTonosAjax, consulta={'plantilla': 'editorial', 'principal': '#FFD400', 'secundario': '#1E3A8A'})
        self.assertEqual(tonos, muros('#FFD400', '#1E3A8A'))
        _, tonos = self._pedir(CatalogoConfigTonosAjax, consulta={'plantilla': 'kinetic', 'principal': '#FFD400', 'secundario': '#1E3A8A'})
        self.assertEqual(tonos, mesa('#FFD400', '#1E3A8A'))

    def test_atrio_guarda_lo_suyo_y_un_panel_viejo_no_lo_borra(self):
        elegido = self.productos[3]
        estado, _ = self._pedir(CatalogoConfigGuardarAjax, {
            'plantilla': 'editorial', 'editorial_portada_producto': elegido.pk, 'editorial_recorrido_3d': False})
        self.assertEqual(estado, 200)
        self.assertEqual(self._pedir(CatalogoConfigGuardarAjax, {'plantilla': 'editorial'})[0], 200)
        config = ConfiguracionCatalogo.get_solo()
        self.assertEqual((config.editorial_portada_producto, config.editorial_recorrido_3d), (elegido, False))
        elegido.publicado = False
        elegido.save()
        self.assertEqual(self._pedir(CatalogoConfigGuardarAjax, {'plantilla': 'editorial', 'editorial_portada_producto': elegido.pk})[0], 400)

    def test_ronda_guarda_lo_suyo_y_un_panel_viejo_no_lo_borra(self):
        elegido = self.productos[3]
        estado, _ = self._pedir(CatalogoConfigGuardarAjax, {
            'plantilla': 'kinetic', 'color_marca_kinetic': '#17181B', 'color_marca_secundario_kinetic': '#D3202B',
            'kinetic_portada_producto': elegido.pk, 'kinetic_giro_3d': False})
        self.assertEqual(estado, 200)
        self.assertEqual(self._pedir(CatalogoConfigGuardarAjax, {'plantilla': 'kinetic'})[0], 200)
        config = ConfiguracionCatalogo.get_solo()
        self.assertEqual((config.kinetic_portada_producto, config.kinetic_giro_3d, config.color_marca_secundario_kinetic), (elegido, False, '#D3202B'))
        elegido.publicado = False
        elegido.save()
        for malo in ({'kinetic_portada_producto': elegido.pk}, {'color_marca_secundario_kinetic': 'red;}'}):
            with self.subTest(malo=malo):
                self.assertEqual(self._pedir(CatalogoConfigGuardarAjax, {'plantilla': 'kinetic', **malo})[0], 400)

    def test_los_productos_grandes_abren_sin_repetirse_entre_paginas(self):
        ConfiguracionCatalogo.objects.filter(pk=ConfiguracionCatalogo.get_solo().pk).update(
            imprenta_destacado1=self.productos[14], imprenta_destacado2=self.productos[3], imprenta_destacado3=self.productos[14])
        paginas = [[p.pk for p in self._home(pagina=n).context['productos']] for n in (1, 2)]
        self.assertEqual(paginas[0][:2], [self.productos[14].pk, self.productos[3].pk])
        self.assertEqual(sorted(paginas[0] + paginas[1]), sorted(p.pk for p in self.productos))
        # Si el cliente ordena o filtra, manda lo que pidió.
        self.assertEqual(self._home(orden='nuevos').context['productos'][0].pk, self.productos[14].pk)
        self.assertEqual(self._home(q='Gaseosa').context['productos'][0].pk, self.productos[0].pk)

    def test_colecciones_en_su_tabla_con_limite_y_sin_enlaces_rotos(self):
        datos = {'tipo': 'producto', 'producto': self.productos[0].pk, 'titulo': 'La de siempre'}
        for _ in range(4):
            estado, guardada = self._pedir(CatalogoColeccionImprentaGuardarAjax, datos)
            self.assertEqual(estado, 200)
        self.assertEqual(self._pedir(CatalogoColeccionImprentaGuardarAjax, datos)[0], 400)
        self.assertFalse(SeleccionEditorialCatalogo.objects.exists())
        self.assertContains(self._home(), 'La de siempre', count=4)
        self.productos[0].publicado = False
        self.productos[0].save()
        self.assertNotContains(self._home(), 'La de siempre')
        self.assertEqual(self._pedir(CatalogoColeccionImprentaEliminarAjax, {'pk': guardada['pk']})[0], 200)
        self.assertEqual(ColeccionImprentaCatalogo.objects.count(), 3)

    def test_las_selecciones_de_editorial_siguen_igual(self):
        estado, _ = self._pedir(CatalogoSeleccionEditorialGuardarAjax, {
            'tipo': 'categoria', 'categoria': self.categoria.pk, 'etiqueta': 'ESPECIAL', 'titulo': 'Para la mesa', 'texto': 'Fresco'})
        self.assertEqual(estado, 200)
        html = self.client.get(reverse('catalogo:home'), {'preview_plantilla': 'editorial'}).content.decode()
        for texto in ('ESPECIAL', 'Para la mesa', 'Fresco', f'categoria={self.categoria.slug}'):
            self.assertIn(texto, html)
        self.assertNotContains(self._home(), 'Para la mesa')

    def test_el_panel_abre_con_las_paletas(self):
        from django.contrib.auth import get_user_model
        self.client.force_login(get_user_model().objects.create_superuser('duena', password='x'))
        respuesta = self.client.get(reverse('core:catalogo_online'))
        for nombre, principal, secundario in PALETAS + PALETAS_ESTUCHE + PALETAS_ATRIO + PALETAS_RONDA:
            self.assertContains(respuesta, nombre)
            self.assertContains(respuesta, f'data-principal="{principal}" data-secundario="{secundario}"')
        self.assertContains(respuesta, 'data-plantilla-valor="imprenta"')
