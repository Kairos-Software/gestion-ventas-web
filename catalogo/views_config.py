import os
import json
import re
import uuid
from datetime import timedelta

from django.contrib.auth.mixins import LoginRequiredMixin
from django.core.files.storage import default_storage
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views import View
from django.http import JsonResponse

from core.permisos import chequear_permiso
from productos.models import CategoriaProducto
from productos.utils_imagenes import comprimir_imagen_subida

from .models import (
    BannerBentoCatalogo, BannerCatalogo, BannerKineticCatalogo, ColeccionImprentaCatalogo, ConfiguracionCatalogo,
    ConsultaKineticCatalogo, EntradaBitacoraKineticCatalogo,
    GondolaAlmacenCatalogo, ImagenInstitucional, MarcaLogoCatalogo, PlantillaCatalogo, PosicionBanner,
    PosicionBannerBento, SeleccionEditorialCatalogo, SlideHeroCatalogo, TickerMensajeCatalogo,
    TickerMensajeKineticCatalogo, TileDestacadoCatalogo, TipoTileDestacado,
    TipoSeleccionEditorial,
)
from .personalizacion import (BORRADOR, CARPETA_FOTOS, fotos_usadas, limpiar_atrio, limpiar_estuche, limpiar_plato,
                              limpiar_revista, url_foto)
from .tintas import estuche, mesa, muros, tintas
from .views import _productos_publicados_base

EXTENSIONES_PERMITIDAS = {'.jpg', '.jpeg', '.png', '.webp'}
MAX_SLIDES = 6
MAX_GALERIA = 8
MAX_BANNERS = 6
MAX_TILES = 16
MAX_GONDOLAS_ALMACEN = 3
MAX_TICKER = 5
MAX_MARCAS = 20
# Bento tiene tres piezas visuales distintas aunque compartan tabla:
# Novedades (rail), Promos del mes (grilla) y Franjas anchas. El cupo es
# independiente por formato; compartir un máximo global dejaba inevitablemente
# incompleta alguna de las tres secciones.
MAX_BANNERS_BENTO_POR_FORMATO = 6
MAX_TICKER_KINETIC = 4
MAX_BANNERS_KINETIC = 3
MAX_BITACORA_KINETIC = 6
MAX_CONSULTAS_KINETIC = 8
MAX_SELECCIONES_EDITORIAL = 6
MAX_COLECCIONES_IMPRENTA = 4


class DatoInvalido(Exception):
    """Algo de lo que mandó el panel no se puede guardar; el mensaje es para quien lo está editando."""


def aplicar_al_catalogo(config, body):
    """
    Pasa a `config` lo que se editó en el panel, sin guardarlo. La usan las
    dos puntas: guardar de verdad y la vista previa de lo que todavía no se
    guardó, así lo que se prueba es exactamente lo que después se publica.
    """
    plantilla = body.get('plantilla') or PlantillaCatalogo.ALMACEN
    if plantilla not in PlantillaCatalogo.values:
        raise DatoInvalido('Plantilla inválida.')

    color_marca = (body.get('color_marca') or '').strip()
    if color_marca and not re.fullmatch(r'#[0-9a-fA-F]{6}', color_marca):
        raise DatoInvalido('Color de marca inválido.')

    color_marca_secundario = (body.get('color_marca_secundario') or '').strip()
    if color_marca_secundario and not re.fullmatch(r'#[0-9a-fA-F]{6}', color_marca_secundario):
        raise DatoInvalido('Color secundario inválido.')

    colores_por_plantilla = {}
    for campo in (
        'color_marca_bento', 'color_marca_secundario_bento',
        'color_marca_lumina', 'color_marca_secundario_lumina',
        'color_marca_kinetic',
        'color_marca_editorial', 'color_marca_secundario_editorial',
        'color_fondo_bento', 'color_fondo_bento_oscuro',
    ):
        valor = (body.get(campo) or '').strip()
        if valor and not re.fullmatch(r'#[0-9a-fA-F]{6}', valor):
            raise DatoInvalido('Color inválido.')
        colores_por_plantilla[campo] = valor

    hero_producto_id = body.get('hero_producto') or None
    hero_producto = None
    if hero_producto_id:
        hero_producto = _productos_publicados_base().filter(pk=hero_producto_id).first()
        if not hero_producto:
            raise DatoInvalido('Producto de hero inválido.')

    hero_spot2_producto_id = body.get('hero_spot2_producto') or None
    hero_spot2_producto = None
    if hero_spot2_producto_id:
        hero_spot2_producto = _productos_publicados_base().filter(pk=hero_spot2_producto_id).first()
        if not hero_spot2_producto:
            raise DatoInvalido('Producto de la tarjeta 2 del hero inválido.')

    directo_hero_productos = {}
    for numero in (1, 2, 3):
        producto_id = body.get(f'directo_hero_producto{numero}') or None
        producto = None
        if producto_id:
            producto = _productos_publicados_base().filter(pk=producto_id).first()
            if not producto:
                raise DatoInvalido(f'El producto {numero} de la vidriera ya no está publicado.')
        directo_hero_productos[numero] = producto

    # Imprenta, Atrio y Ronda: solo se tocan los datos que vienen en el pedido. Un
    # panel que quedó abierto de antes (o en caché) no los manda, y no tiene
    # que borrarlos.
    imprenta = {}
    for campo in ('color_marca_imprenta', 'color_marca_secundario_imprenta', 'color_marca_secundario_kinetic'):
        if campo in body:
            valor = (body[campo] or '').strip()
            if valor and not re.fullmatch(r'#[0-9a-fA-F]{6}', valor):
                raise DatoInvalido('Color inválido.')
            imprenta[campo] = valor
    for campo, que_es in (('imprenta_tapa_producto', 'de tapa de Imprenta'), ('imprenta_destacado1', 'grande 1 de Imprenta'),
                          ('imprenta_destacado2', 'grande 2 de Imprenta'), ('imprenta_destacado3', 'grande 3 de Imprenta'),
                          ('editorial_portada_producto', 'de la entrada de Atrio'),
                          ('kinetic_portada_producto', 'que abre la portada de Ronda')):
        if campo in body:
            producto = None
            if body[campo]:
                producto = _productos_publicados_base().filter(pk=body[campo]).first()
                if not producto:
                    raise DatoInvalido(f'El producto {que_es} ya no está publicado.')
            imprenta[campo] = producto
    for campo in ('imprenta_revista_3d', 'editorial_recorrido_3d', 'kinetic_giro_3d'):
        if campo in body:
            imprenta[campo] = bool(body[campo])
    for campo, limpiar in (('imprenta_revista', limpiar_revista), ('kinetic_plato', limpiar_plato),
                           ('editorial_muros', limpiar_atrio), ('lumina_estuche', limpiar_estuche)):
        if campo in body:
            imprenta[campo] = limpiar(body[campo])

    for campo, valor in imprenta.items():
        setattr(config, campo, valor)
    config.plantilla          = plantilla
    config.hero_titulo        = (body.get('hero_titulo') or '').strip()[:200]
    config.hero_subtitulo     = (body.get('hero_subtitulo') or '').strip()
    config.hero_producto      = hero_producto
    config.hero_imagen_sin_fondo = bool(body.get('hero_imagen_sin_fondo'))
    config.tiles_destacados_titulo = (body.get('tiles_destacados_titulo') or '').strip()[:100]
    config.hero_spot2_producto = hero_spot2_producto
    config.directo_hero_producto1 = directo_hero_productos[1]
    config.directo_hero_producto2 = directo_hero_productos[2]
    config.directo_hero_producto3 = directo_hero_productos[3]
    config.sobre_nosotros     = (body.get('sobre_nosotros') or '').strip()
    config.mostrar_historia_en_home = bool(body.get('mostrar_historia_en_home', True))
    config.cta_final_titulo       = (body.get('cta_final_titulo') or '').strip()[:150]
    config.cta_final_texto        = (body.get('cta_final_texto') or '').strip()[:250]
    config.cta_final_boton_texto  = (body.get('cta_final_boton_texto') or '').strip()[:40]
    config.cta_final_boton_url    = (body.get('cta_final_boton_url') or '').strip()[:300]
    config.contacto_texto     = (body.get('contacto_texto') or '').strip()
    config.color_marca        = color_marca
    config.color_marca_secundario = color_marca_secundario
    config.color_marca_bento              = colores_por_plantilla['color_marca_bento']
    config.color_marca_secundario_bento   = colores_por_plantilla['color_marca_secundario_bento']
    config.color_marca_lumina             = colores_por_plantilla['color_marca_lumina']
    config.color_marca_secundario_lumina  = colores_por_plantilla['color_marca_secundario_lumina']
    config.color_marca_kinetic            = colores_por_plantilla['color_marca_kinetic']
    config.color_marca_editorial          = colores_por_plantilla['color_marca_editorial']
    config.color_marca_secundario_editorial = colores_por_plantilla['color_marca_secundario_editorial']
    config.color_fondo_bento              = colores_por_plantilla['color_fondo_bento']
    config.color_fondo_bento_oscuro       = colores_por_plantilla['color_fondo_bento_oscuro']
    config.kinetic_hero_stat1_titulo = (body.get('kinetic_hero_stat1_titulo') or '').strip()[:20]
    config.kinetic_hero_stat1_valor  = (body.get('kinetic_hero_stat1_valor') or '').strip()[:40]
    config.kinetic_hero_stat2_titulo = (body.get('kinetic_hero_stat2_titulo') or '').strip()[:20]
    config.kinetic_hero_stat2_valor  = (body.get('kinetic_hero_stat2_valor') or '').strip()[:40]
    config.kinetic_hero_stat3_titulo = (body.get('kinetic_hero_stat3_titulo') or '').strip()[:20]
    config.kinetic_hero_stat3_valor  = (body.get('kinetic_hero_stat3_valor') or '').strip()[:40]
    config.nav_catalogo_label = (body.get('nav_catalogo_label') or '').strip()[:30]
    config.nav_ofertas_label  = (body.get('nav_ofertas_label') or '').strip()[:30]
    config.nav_combos_label   = (body.get('nav_combos_label') or '').strip()[:30]
    config.nav_tienda_label   = (body.get('nav_tienda_label') or '').strip()[:30]

    config.institucional_titulo = (body.get('institucional_titulo') or '').strip()[:200]
    config.institucional_bajada = (body.get('institucional_bajada') or '').strip()
    config.destacado1_titulo = (body.get('destacado1_titulo') or '').strip()[:80]
    config.destacado1_texto  = (body.get('destacado1_texto') or '').strip()[:200]
    config.destacado2_titulo = (body.get('destacado2_titulo') or '').strip()[:80]
    config.destacado2_texto  = (body.get('destacado2_texto') or '').strip()[:200]
    config.destacado3_titulo = (body.get('destacado3_titulo') or '').strip()[:80]
    config.destacado3_texto  = (body.get('destacado3_texto') or '').strip()[:200]
    config.horarios_texto = (body.get('horarios_texto') or '').strip()
    config.instagram_url  = (body.get('instagram_url') or '').strip()[:200]
    config.facebook_url   = (body.get('facebook_url') or '').strip()[:200]
    config.tiktok_url     = (body.get('tiktok_url') or '').strip()[:200]


class CatalogoConfigGuardarAjax(LoginRequiredMixin, View):
    """POST JSON con los textos y la plantilla del catálogo público (crea o actualiza el único registro)."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        config = ConfiguracionCatalogo.get_solo()
        fotos_antes = fotos_usadas(config.imprenta_revista, config.kinetic_plato, config.lumina_estuche)
        try:
            aplicar_al_catalogo(config, body)
        except DatoInvalido as e:
            return JsonResponse({'error': str(e)}, status=400)
        config.save()
        request.session.pop(BORRADOR, None)
        _borrar_fotos_sueltas(fotos_antes, fotos_usadas(config.imprenta_revista, config.kinetic_plato, config.lumina_estuche))
        return JsonResponse({'ok': True})


def _borrar_fotos_sueltas(antes, ahora):
    """Las que se sacaron de la revista, del plato o del estuche, y las que se subieron hace días y nunca se guardaron."""
    sueltas = antes - ahora
    if default_storage.exists(CARPETA_FOTOS):
        ayer = timezone.now() - timedelta(days=1)
        for nombre in default_storage.listdir(CARPETA_FOTOS)[1]:
            ruta = CARPETA_FOTOS + nombre
            if ruta not in ahora and default_storage.get_modified_time(ruta) < ayer:
                sueltas.add(ruta)
    for ruta in sueltas:
        default_storage.delete(ruta)


class CatalogoConfigBorradorAjax(LoginRequiredMixin, View):
    """
    POST JSON con lo mismo que Guardar: queda en la sesión de quien edita y
    solo lo ve su vista previa (?borrador=1, ver _config en views.py). El
    catálogo público no cambia.
    """

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        try:
            body = json.loads(request.body)
            aplicar_al_catalogo(ConfiguracionCatalogo.get_solo(), body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)
        except DatoInvalido as e:
            return JsonResponse({'error': str(e)}, status=400)
        request.session[BORRADOR] = body
        return JsonResponse({'ok': True})


class CatalogoConfigFotoAjax(LoginRequiredMixin, View):
    """POST (FormData, campo 'imagen') = sube una foto para la revista o el plato. Queda usada recién al guardar."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        if os.path.splitext(archivo.name)[1].lower() not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)
        try:
            archivo = comprimir_imagen_subida(archivo)
        except OSError:      # no es una imagen o está cortada
            return JsonResponse({'error': 'No se pudo leer esa imagen. Probá con otra.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        ruta = default_storage.save(f'{CARPETA_FOTOS}{uuid.uuid4().hex}{ext}', archivo)
        return JsonResponse({'ok': True, 'foto': ruta, 'imagen_url': url_foto(ruta)})


class CatalogoConfigHeroImagenAjax(LoginRequiredMixin, View):
    """POST (FormData, campo 'imagen') = subir/reemplazar la imagen del hero. DELETE = quitarla."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)

        # Mismo criterio que las fotos de producto (ver productos/utils_imagenes.py):
        # comprimir siempre en vez de rechazar por tamaño — una foto de celular
        # sin comprimir puede pesar varios MB y el dueño no tiene por qué saber
        # que hay que "bajarle el peso" antes de subirla.
        archivo = comprimir_imagen_subida(archivo)

        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        config.hero_imagen = archivo
        config.save(update_fields=['hero_imagen'])
        return JsonResponse({'ok': True, 'imagen_url': config.hero_imagen.url})

    def delete(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        config.hero_imagen = None
        config.save(update_fields=['hero_imagen'])
        return JsonResponse({'ok': True})

    def _borrar_archivo_actual(self, config):
        if config.hero_imagen and os.path.isfile(config.hero_imagen.path):
            os.remove(config.hero_imagen.path)


class CatalogoConfigHeroSpot1ImagenAjax(LoginRequiredMixin, View):
    """POST (FormData, campo 'imagen') = subir/reemplazar la imagen de la tarjeta 1 del hero (Bento). DELETE = quitarla."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)

        # Mismo criterio que las fotos de producto (ver productos/utils_imagenes.py):
        # comprimir siempre en vez de rechazar por tamaño — una foto de celular
        # sin comprimir puede pesar varios MB y el dueño no tiene por qué saber
        # que hay que "bajarle el peso" antes de subirla.
        archivo = comprimir_imagen_subida(archivo)

        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        config.hero_spot1_imagen = archivo
        config.save(update_fields=['hero_spot1_imagen'])
        return JsonResponse({'ok': True, 'imagen_url': config.hero_spot1_imagen.url})

    def delete(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        config.hero_spot1_imagen = None
        config.save(update_fields=['hero_spot1_imagen'])
        return JsonResponse({'ok': True})

    def _borrar_archivo_actual(self, config):
        if config.hero_spot1_imagen and os.path.isfile(config.hero_spot1_imagen.path):
            os.remove(config.hero_spot1_imagen.path)


class CatalogoConfigHeroSpot2ImagenAjax(LoginRequiredMixin, View):
    """POST (FormData, campo 'imagen') = subir/reemplazar la imagen de la tarjeta 2 del hero (Bento). DELETE = quitarla."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)

        # Mismo criterio que las fotos de producto (ver productos/utils_imagenes.py):
        # comprimir siempre en vez de rechazar por tamaño — una foto de celular
        # sin comprimir puede pesar varios MB y el dueño no tiene por qué saber
        # que hay que "bajarle el peso" antes de subirla.
        archivo = comprimir_imagen_subida(archivo)

        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        config.hero_spot2_imagen = archivo
        config.save(update_fields=['hero_spot2_imagen'])
        return JsonResponse({'ok': True, 'imagen_url': config.hero_spot2_imagen.url})

    def delete(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        config.hero_spot2_imagen = None
        config.save(update_fields=['hero_spot2_imagen'])
        return JsonResponse({'ok': True})

    def _borrar_archivo_actual(self, config):
        if config.hero_spot2_imagen and os.path.isfile(config.hero_spot2_imagen.path):
            os.remove(config.hero_spot2_imagen.path)


class CatalogoConfigDirectoHeroImagenAjax(LoginRequiredMixin, View):
    """Sube, reemplaza o quita una de las tres fotos propias de la plantilla Vidriera."""
    numero = None

    @property
    def campo(self):
        return f'directo_hero_imagen{self.numero}'

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)
        archivo = comprimir_imagen_subida(archivo)
        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        setattr(config, self.campo, archivo)
        config.save(update_fields=[self.campo])
        return JsonResponse({'ok': True, 'imagen_url': getattr(config, self.campo).url})

    def delete(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        setattr(config, self.campo, None)
        config.save(update_fields=[self.campo])
        return JsonResponse({'ok': True})

    def _borrar_archivo_actual(self, config):
        imagen = getattr(config, self.campo)
        if imagen and os.path.isfile(imagen.path):
            os.remove(imagen.path)


class CatalogoConfigImprentaTapaImagenAjax(CatalogoConfigDirectoHeroImagenAjax):
    """Sube, reemplaza o quita la foto de tapa de Imprenta."""
    campo = 'imprenta_tapa_imagen'


class CatalogoConfigEditorialPortadaImagenAjax(CatalogoConfigDirectoHeroImagenAjax):
    """Sube, reemplaza o quita la foto de la entrada de Atrio."""
    campo = 'editorial_portada_imagen'


class CatalogoConfigTonosAjax(LoginRequiredMixin, View):
    """GET = los tonos que tendría Imprenta, Estuche, Atrio o Ronda con dos colores todavía sin guardar (vista previa en vivo del panel)."""

    def get(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        tonos = {PlantillaCatalogo.LUMINA: estuche, PlantillaCatalogo.EDITORIAL: muros, PlantillaCatalogo.KINETIC: mesa}.get(request.GET.get('plantilla'), tintas)
        return JsonResponse(tonos(request.GET.get('principal'), request.GET.get('secundario')))


class CatalogoConfigCtaFinalImagenAjax(LoginRequiredMixin, View):
    """POST (FormData, campo 'imagen') = subir/reemplazar la imagen de fondo de la banda final (Bento). DELETE = quitarla."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)

        archivo = comprimir_imagen_subida(archivo)

        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        config.cta_final_imagen = archivo
        config.save(update_fields=['cta_final_imagen'])
        return JsonResponse({'ok': True, 'imagen_url': config.cta_final_imagen.url})

    def delete(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        config.cta_final_imagen = None
        config.save(update_fields=['cta_final_imagen'])
        return JsonResponse({'ok': True})

    def _borrar_archivo_actual(self, config):
        if config.cta_final_imagen and os.path.isfile(config.cta_final_imagen.path):
            os.remove(config.cta_final_imagen.path)


class CatalogoKineticHeroFondoAjax(LoginRequiredMixin, View):
    """POST (FormData, campo 'imagen') = subir/reemplazar la foto de fondo de la portada de Ronda. DELETE = quitarlo."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)

        # Mismo criterio que las fotos de producto (ver productos/utils_imagenes.py):
        # comprimir siempre en vez de rechazar por tamaño — una foto de celular
        # sin comprimir puede pesar varios MB y el dueño no tiene por qué saber
        # que hay que "bajarle el peso" antes de subirla.
        archivo = comprimir_imagen_subida(archivo)

        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        config.kinetic_hero_fondo = archivo
        config.save(update_fields=['kinetic_hero_fondo'])
        return JsonResponse({'ok': True, 'imagen_url': config.kinetic_hero_fondo.url})

    def delete(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        config.kinetic_hero_fondo = None
        config.save(update_fields=['kinetic_hero_fondo'])
        return JsonResponse({'ok': True})

    def _borrar_archivo_actual(self, config):
        if config.kinetic_hero_fondo and os.path.isfile(config.kinetic_hero_fondo.path):
            os.remove(config.kinetic_hero_fondo.path)


class CatalogoInstitucionalImagenAjax(LoginRequiredMixin, View):
    """POST (FormData, campo 'imagen') = subir/reemplazar la portada de /la-tienda/. DELETE = quitarla."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)

        # Mismo criterio que las fotos de producto (ver productos/utils_imagenes.py):
        # comprimir siempre en vez de rechazar por tamaño — una foto de celular
        # sin comprimir puede pesar varios MB y el dueño no tiene por qué saber
        # que hay que "bajarle el peso" antes de subirla.
        archivo = comprimir_imagen_subida(archivo)

        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        config.institucional_imagen = archivo
        config.save(update_fields=['institucional_imagen'])
        return JsonResponse({'ok': True, 'imagen_url': config.institucional_imagen.url})

    def delete(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        config = ConfiguracionCatalogo.get_solo()
        self._borrar_archivo_actual(config)
        config.institucional_imagen = None
        config.save(update_fields=['institucional_imagen'])
        return JsonResponse({'ok': True})

    def _borrar_archivo_actual(self, config):
        if config.institucional_imagen and os.path.isfile(config.institucional_imagen.path):
            os.remove(config.institucional_imagen.path)


class CatalogoSlideGuardarAjax(LoginRequiredMixin, View):
    """
    POST JSON con los textos de un slide del carrusel (plantilla "bento").
    Sin 'pk' = crea uno nuevo (hasta MAX_SLIDES). Con 'pk' = actualiza.
    La imagen se sube después, en un segundo paso, contra
    CatalogoSlideImagenAjax — recién ahí existe un pk al que asociarla.
    """

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        titulo = (body.get('titulo') or '').strip()
        if not titulo:
            return JsonResponse({'error': 'El título es obligatorio.'}, status=400)

        config = ConfiguracionCatalogo.get_solo()
        pk = body.get('pk')
        if pk:
            slide = get_object_or_404(SlideHeroCatalogo, pk=pk, configuracion=config)
        else:
            if config.slides.count() >= MAX_SLIDES:
                return JsonResponse({'error': f'Máximo {MAX_SLIDES} slides.'}, status=400)
            slide = SlideHeroCatalogo(configuracion=config)

        slide.eyebrow     = (body.get('eyebrow') or '').strip()
        slide.titulo      = titulo
        slide.descripcion = (body.get('descripcion') or '').strip()
        slide.cta_texto   = (body.get('cta_texto') or '').strip() or 'Ver catálogo completo'
        slide.save()

        return JsonResponse({'ok': True, 'pk': slide.pk})


class CatalogoSlideImagenAjax(LoginRequiredMixin, View):
    """POST (FormData, campos 'pk' + 'imagen') = subir/reemplazar la imagen de un slide ya creado."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        pk = request.POST.get('pk')
        slide = get_object_or_404(SlideHeroCatalogo, pk=pk, configuracion=ConfiguracionCatalogo.get_solo())

        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)

        # Mismo criterio que las fotos de producto (ver productos/utils_imagenes.py):
        # comprimir siempre en vez de rechazar por tamaño — una foto de celular
        # sin comprimir puede pesar varios MB y el dueño no tiene por qué saber
        # que hay que "bajarle el peso" antes de subirla.
        archivo = comprimir_imagen_subida(archivo)

        if slide.imagen and os.path.isfile(slide.imagen.path):
            os.remove(slide.imagen.path)
        slide.imagen = archivo
        slide.save(update_fields=['imagen'])
        return JsonResponse({'ok': True, 'imagen_url': slide.imagen.url})


class CatalogoSlideEliminarAjax(LoginRequiredMixin, View):
    """POST JSON {'pk': ...} — borra un slide y su imagen. Borrado físico simple: a
    diferencia de CuentaCaja, un slide no tiene ninguna relación downstream."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        slide = get_object_or_404(
            SlideHeroCatalogo, pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        if slide.imagen and os.path.isfile(slide.imagen.path):
            os.remove(slide.imagen.path)
        slide.delete()
        return JsonResponse({'ok': True})


class CatalogoBannerGuardarAjax(LoginRequiredMixin, View):
    """
    POST JSON con los textos de un banner promocional (opcional, hasta
    MAX_BANNERS). Sin 'pk' = crea uno nuevo. Con 'pk' = actualiza. La
    imagen (opcional) se sube después, en un segundo paso, contra
    CatalogoBannerImagenAjax — mismo patrón que los slides.
    """

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        titulo = (body.get('titulo') or '').strip()
        if not titulo:
            return JsonResponse({'error': 'El título es obligatorio.'}, status=400)

        color_fondo = (body.get('color_fondo') or '').strip()
        if color_fondo and not re.fullmatch(r'#[0-9a-fA-F]{6}', color_fondo):
            return JsonResponse({'error': 'Color de fondo inválido.'}, status=400)

        config = ConfiguracionCatalogo.get_solo()
        pk = body.get('pk')
        if pk:
            banner = get_object_or_404(BannerCatalogo, pk=pk, configuracion=config)
            # Las ubicaciones se administran en bloques separados. Al editar,
            # el banner queda fijado al bloque donde fue creado.
            posicion = banner.posicion
        else:
            posicion = body.get('posicion') or PosicionBanner.DEBAJO_HERO
            if posicion not in PosicionBanner.values:
                return JsonResponse({'error': 'Ubicación inválida.'}, status=400)
            if config.banners.count() >= MAX_BANNERS:
                return JsonResponse({'error': f'Máximo {MAX_BANNERS} banners.'}, status=400)
            banner = BannerCatalogo(configuracion=config)

        banner.titulo      = titulo
        banner.texto       = (body.get('texto') or '').strip()
        banner.posicion    = posicion
        banner.color_fondo = color_fondo
        banner.cta_texto   = (body.get('cta_texto') or '').strip()
        banner.cta_url     = (body.get('cta_url') or '').strip()
        banner.activo      = bool(body.get('activo', True))
        banner.save()

        return JsonResponse({'ok': True, 'pk': banner.pk})


class CatalogoBannerImagenAjax(LoginRequiredMixin, View):
    """POST (FormData, campos 'pk' + 'imagen') = subir/reemplazar la imagen de un banner ya creado."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        pk = request.POST.get('pk')
        banner = get_object_or_404(BannerCatalogo, pk=pk, configuracion=ConfiguracionCatalogo.get_solo())

        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)

        # Mismo criterio que las fotos de producto (ver productos/utils_imagenes.py):
        # comprimir siempre en vez de rechazar por tamaño — una foto de celular
        # sin comprimir puede pesar varios MB y el dueño no tiene por qué saber
        # que hay que "bajarle el peso" antes de subirla.
        archivo = comprimir_imagen_subida(archivo)

        if banner.imagen and os.path.isfile(banner.imagen.path):
            os.remove(banner.imagen.path)
        banner.imagen = archivo
        banner.save(update_fields=['imagen'])
        return JsonResponse({'ok': True, 'imagen_url': banner.imagen.url})

    def delete(self, request):
        """Quitar la imagen sin borrar el banner — vuelve a mostrarse como bloque de color sólido."""
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        banner = get_object_or_404(BannerCatalogo, pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo())
        if banner.imagen and os.path.isfile(banner.imagen.path):
            os.remove(banner.imagen.path)
        banner.imagen = None
        banner.save(update_fields=['imagen'])
        return JsonResponse({'ok': True})


class CatalogoBannerEliminarAjax(LoginRequiredMixin, View):
    """POST JSON {'pk': ...} — borra un banner y su imagen."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        banner = get_object_or_404(
            BannerCatalogo, pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        if banner.imagen and os.path.isfile(banner.imagen.path):
            os.remove(banner.imagen.path)
        banner.delete()
        return JsonResponse({'ok': True})


class CatalogoTileGuardarAjax(LoginRequiredMixin, View):
    """
    POST JSON con los datos de un tile de categoría/marca destacada
    (plantilla "almacen"). Sin 'pk' = crea uno nuevo (hasta MAX_TILES).
    Con 'pk' = actualiza. La imagen se sube después, en un segundo paso,
    contra CatalogoTileImagenAjax — mismo patrón que los slides.
    """

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        config = ConfiguracionCatalogo.get_solo()
        pk = body.get('pk')
        if pk:
            tile = get_object_or_404(TileDestacadoCatalogo, pk=pk, configuracion=config)
            # Categorías y marcas se administran en grupos separados. Al editar,
            # el tipo original queda bloqueado para no convertir una en la otra.
            tipo = tile.tipo
        else:
            tipo = body.get('tipo') or TipoTileDestacado.CATEGORIA
            if tipo not in TipoTileDestacado.values:
                return JsonResponse({'error': 'Tipo inválido.'}, status=400)
            if config.tiles_destacados.count() >= MAX_TILES:
                return JsonResponse({'error': f'Máximo {MAX_TILES} categorías/marcas destacadas.'}, status=400)
            tile = TileDestacadoCatalogo(configuracion=config)

        categoria = None
        marca = ''
        if tipo == TipoTileDestacado.CATEGORIA:
            categoria_id = body.get('categoria') or None
            if not categoria_id:
                return JsonResponse({'error': 'Elegí una categoría.'}, status=400)
            categoria = CategoriaProducto.objects.filter(pk=categoria_id).first()
            if not categoria:
                return JsonResponse({'error': 'Categoría inválida.'}, status=400)
        else:
            marca = (body.get('marca') or '').strip()
            if not marca:
                return JsonResponse({'error': 'Escribí una marca.'}, status=400)

        tile.tipo      = tipo
        tile.categoria = categoria
        tile.marca     = marca
        tile.etiqueta  = (body.get('etiqueta') or '').strip()
        tile.activo    = bool(body.get('activo', True))
        tile.save()

        return JsonResponse({'ok': True, 'pk': tile.pk})


class CatalogoTileImagenAjax(LoginRequiredMixin, View):
    """POST (FormData, campos 'pk' + 'imagen') = subir/reemplazar la imagen de un tile ya creado."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        pk = request.POST.get('pk')
        tile = get_object_or_404(TileDestacadoCatalogo, pk=pk, configuracion=ConfiguracionCatalogo.get_solo())

        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)

        # Mismo criterio que las fotos de producto (ver productos/utils_imagenes.py):
        # comprimir siempre en vez de rechazar por tamaño — una foto de celular
        # sin comprimir puede pesar varios MB y el dueño no tiene por qué saber
        # que hay que "bajarle el peso" antes de subirla.
        archivo = comprimir_imagen_subida(archivo)

        if tile.imagen and os.path.isfile(tile.imagen.path):
            os.remove(tile.imagen.path)
        tile.imagen = archivo
        tile.save(update_fields=['imagen'])
        return JsonResponse({'ok': True, 'imagen_url': tile.imagen.url})


class CatalogoTileEliminarAjax(LoginRequiredMixin, View):
    """POST JSON {'pk': ...} — borra un tile y su imagen."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        tile = get_object_or_404(
            TileDestacadoCatalogo, pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        if tile.imagen and os.path.isfile(tile.imagen.path):
            os.remove(tile.imagen.path)
        tile.delete()
        return JsonResponse({'ok': True})


class CatalogoGondolaAlmacenGuardarAjax(LoginRequiredMixin, View):
    """Crea o edita una fila automática de productos de Almacén."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        categoria = CategoriaProducto.objects.filter(
            pk=body.get('categoria'), activo=True,
        ).first()
        if not categoria:
            return JsonResponse({'error': 'Elegí una categoría válida.'}, status=400)

        config = ConfiguracionCatalogo.get_solo()
        pk = body.get('pk')
        if pk:
            gondola = get_object_or_404(
                GondolaAlmacenCatalogo, pk=pk, configuracion=config,
            )
        else:
            if config.gondolas_almacen.count() >= MAX_GONDOLAS_ALMACEN:
                return JsonResponse({
                    'error': f'Máximo {MAX_GONDOLAS_ALMACEN} filas de productos.',
                }, status=400)
            gondola = GondolaAlmacenCatalogo(configuracion=config)

        repetida = config.gondolas_almacen.filter(categoria=categoria)
        if pk:
            repetida = repetida.exclude(pk=gondola.pk)
        if repetida.exists():
            return JsonResponse({'error': 'Esa categoría ya tiene una fila de productos.'}, status=400)

        gondola.categoria = categoria
        gondola.titulo = (body.get('titulo') or '').strip()
        gondola.subtitulo = (body.get('subtitulo') or '').strip()
        gondola.activo = bool(body.get('activo', True))
        gondola.save()
        return JsonResponse({'ok': True, 'pk': gondola.pk})


class CatalogoGondolaAlmacenEliminarAjax(LoginRequiredMixin, View):
    """Elimina una fila de productos de Almacén; nunca elimina su categoría."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        gondola = get_object_or_404(
            GondolaAlmacenCatalogo,
            pk=body.get('pk'),
            configuracion=ConfiguracionCatalogo.get_solo(),
        )
        gondola.delete()
        return JsonResponse({'ok': True})


class CatalogoTickerGuardarAjax(LoginRequiredMixin, View):
    """
    POST JSON con el texto de un mensaje de la barra de anuncios (plantilla
    "bento"). Sin 'pk' = crea uno nuevo (hasta MAX_TICKER). Con 'pk' =
    actualiza. Sin imagen — es solo texto, no hace falta un segundo paso.
    """

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        texto = (body.get('texto') or '').strip()
        if not texto:
            return JsonResponse({'error': 'Escribí el mensaje.'}, status=400)

        config = ConfiguracionCatalogo.get_solo()
        pk = body.get('pk')
        if pk:
            mensaje = get_object_or_404(TickerMensajeCatalogo, pk=pk, configuracion=config)
        else:
            if config.ticker_mensajes.count() >= MAX_TICKER:
                return JsonResponse({'error': f'Máximo {MAX_TICKER} mensajes.'}, status=400)
            mensaje = TickerMensajeCatalogo(configuracion=config)

        mensaje.texto  = texto
        mensaje.activo = bool(body.get('activo', True))
        mensaje.save()

        return JsonResponse({'ok': True, 'pk': mensaje.pk})


class CatalogoTickerEliminarAjax(LoginRequiredMixin, View):
    """POST JSON {'pk': ...} — borra un mensaje de la barra de anuncios."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        mensaje = get_object_or_404(
            TickerMensajeCatalogo, pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        mensaje.delete()
        return JsonResponse({'ok': True})


class CatalogoMarcaGuardarAjax(LoginRequiredMixin, View):
    """
    POST JSON con el nombre de una marca (fila "Nuestras marcas", plantilla
    "bento"). Sin 'pk' = crea una nueva (hasta MAX_MARCAS). Con 'pk' =
    actualiza. El logo se sube después, en un segundo paso, contra
    CatalogoMarcaImagenAjax — mismo patrón que los tiles.
    """

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        nombre = (body.get('nombre') or '').strip()
        if not nombre:
            return JsonResponse({'error': 'Escribí el nombre de la marca.'}, status=400)

        config = ConfiguracionCatalogo.get_solo()
        pk = body.get('pk')
        if pk:
            marca = get_object_or_404(MarcaLogoCatalogo, pk=pk, configuracion=config)
        else:
            if config.marcas_logo.count() >= MAX_MARCAS:
                return JsonResponse({'error': f'Máximo {MAX_MARCAS} marcas.'}, status=400)
            marca = MarcaLogoCatalogo(configuracion=config)

        marca.nombre = nombre
        marca.activo = bool(body.get('activo', True))
        marca.save()

        return JsonResponse({'ok': True, 'pk': marca.pk})


class CatalogoMarcaImagenAjax(LoginRequiredMixin, View):
    """POST (FormData, campos 'pk' + 'imagen') = subir/reemplazar el logo de una marca ya creada."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        pk = request.POST.get('pk')
        marca = get_object_or_404(MarcaLogoCatalogo, pk=pk, configuracion=ConfiguracionCatalogo.get_solo())

        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)

        archivo = comprimir_imagen_subida(archivo)

        if marca.logo and os.path.isfile(marca.logo.path):
            os.remove(marca.logo.path)
        marca.logo = archivo
        marca.save(update_fields=['logo'])
        return JsonResponse({'ok': True, 'imagen_url': marca.logo.url})


class CatalogoMarcaEliminarAjax(LoginRequiredMixin, View):
    """POST JSON {'pk': ...} — borra una marca y su logo."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        marca = get_object_or_404(
            MarcaLogoCatalogo, pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        if marca.logo and os.path.isfile(marca.logo.path):
            os.remove(marca.logo.path)
        marca.delete()
        return JsonResponse({'ok': True})


class CatalogoBannerBentoGuardarAjax(LoginRequiredMixin, View):
    """
    Versión Bento de CatalogoBannerGuardarAjax — mismo flujo (imagen en un
    segundo paso contra CatalogoBannerBentoImagenAjax), tabla propia
    (BannerBentoCatalogo), sin cruzarse con los banners de Almacén.
    """

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        titulo = (body.get('titulo') or '').strip()
        if not titulo:
            return JsonResponse({'error': 'El título es obligatorio.'}, status=400)

        posicion = body.get('posicion') or PosicionBannerBento.NOVEDADES
        if posicion not in PosicionBannerBento.values:
            return JsonResponse({'error': 'Ubicación inválida.'}, status=400)

        color_fondo = (body.get('color_fondo') or '').strip()
        if color_fondo and not re.fullmatch(r'#[0-9a-fA-F]{6}', color_fondo):
            return JsonResponse({'error': 'Color de fondo inválido.'}, status=400)

        config = ConfiguracionCatalogo.get_solo()
        pk = body.get('pk')
        if pk:
            banner = get_object_or_404(BannerBentoCatalogo, pk=pk, configuracion=config)
        else:
            banner = BannerBentoCatalogo(configuracion=config)

        formatos = {
            'novedades': {
                'posiciones': [PosicionBannerBento.NOVEDADES],
                'etiqueta': 'Novedades',
            },
            'promos': {
                'posiciones': [PosicionBannerBento.PROMOS_MES],
                'etiqueta': 'Promos del mes',
            },
            'franjas': {
                'posiciones': [
                    PosicionBannerBento.ANTES_DESTACADOS,
                    PosicionBannerBento.ANTES_COMBOS,
                ],
                'etiqueta': 'Franjas anchas',
            },
        }
        formato = next(
            datos for datos in formatos.values() if posicion in datos['posiciones']
        )
        banners_del_formato = config.banners_bento.filter(
            posicion__in=formato['posiciones'],
        )
        if pk:
            banners_del_formato = banners_del_formato.exclude(pk=banner.pk)
        if banners_del_formato.count() >= MAX_BANNERS_BENTO_POR_FORMATO:
            return JsonResponse({
                'error': (
                    f'Máximo {MAX_BANNERS_BENTO_POR_FORMATO} banners en '
                    f'{formato["etiqueta"]}.'
                ),
            }, status=400)

        banner.titulo      = titulo
        banner.texto       = (body.get('texto') or '').strip()
        banner.posicion    = posicion
        banner.color_fondo = color_fondo
        banner.cta_texto   = (body.get('cta_texto') or '').strip()
        banner.cta_url     = (body.get('cta_url') or '').strip()
        banner.activo      = bool(body.get('activo', True))
        banner.save()

        return JsonResponse({'ok': True, 'pk': banner.pk})


class CatalogoBannerBentoImagenAjax(LoginRequiredMixin, View):
    """POST (FormData, campos 'pk' + 'imagen') = subir/reemplazar la imagen de un banner de Bento ya creado."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        pk = request.POST.get('pk')
        banner = get_object_or_404(BannerBentoCatalogo, pk=pk, configuracion=ConfiguracionCatalogo.get_solo())

        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)

        archivo = comprimir_imagen_subida(archivo)

        if banner.imagen and os.path.isfile(banner.imagen.path):
            os.remove(banner.imagen.path)
        banner.imagen = archivo
        banner.save(update_fields=['imagen'])
        return JsonResponse({'ok': True, 'imagen_url': banner.imagen.url})

    def delete(self, request):
        """Quitar la imagen sin borrar el banner — vuelve a mostrarse como bloque de color sólido."""
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        banner = get_object_or_404(BannerBentoCatalogo, pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo())
        if banner.imagen and os.path.isfile(banner.imagen.path):
            os.remove(banner.imagen.path)
        banner.imagen = None
        banner.save(update_fields=['imagen'])
        return JsonResponse({'ok': True})


class CatalogoBannerBentoEliminarAjax(LoginRequiredMixin, View):
    """POST JSON {'pk': ...} — borra un banner de Bento y su imagen."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        banner = get_object_or_404(
            BannerBentoCatalogo, pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        if banner.imagen and os.path.isfile(banner.imagen.path):
            os.remove(banner.imagen.path)
        banner.delete()
        return JsonResponse({'ok': True})


class CatalogoTickerKineticGuardarAjax(LoginRequiredMixin, View):
    """
    Versión Kinetic de CatalogoTickerGuardarAjax — mismo flujo, tabla
    propia (TickerMensajeKineticCatalogo), rota en la barra de estado en
    vez de en la franja de anuncios de Bento.
    """

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        texto = (body.get('texto') or '').strip()
        if not texto:
            return JsonResponse({'error': 'Escribí el mensaje.'}, status=400)

        config = ConfiguracionCatalogo.get_solo()
        pk = body.get('pk')
        if pk:
            mensaje = get_object_or_404(TickerMensajeKineticCatalogo, pk=pk, configuracion=config)
        else:
            if config.ticker_mensajes_kinetic.count() >= MAX_TICKER_KINETIC:
                return JsonResponse({'error': f'Máximo {MAX_TICKER_KINETIC} mensajes.'}, status=400)
            mensaje = TickerMensajeKineticCatalogo(configuracion=config)

        mensaje.texto  = texto[:80]
        mensaje.activo = bool(body.get('activo', True))
        mensaje.save()

        return JsonResponse({'ok': True, 'pk': mensaje.pk})


class CatalogoTickerKineticEliminarAjax(LoginRequiredMixin, View):
    """POST JSON {'pk': ...} — borra un mensaje de la barra de estado (Kinetic)."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        mensaje = get_object_or_404(
            TickerMensajeKineticCatalogo, pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        mensaje.delete()
        return JsonResponse({'ok': True})


class CatalogoBannerKineticGuardarAjax(LoginRequiredMixin, View):
    """
    Versión Kinetic de CatalogoBannerBentoGuardarAjax — mismo flujo (imagen
    en un segundo paso contra CatalogoBannerKineticImagenAjax), tabla
    propia (BannerKineticCatalogo). Sin 'posicion': Kinetic solo tiene un
    destino visual (el rail debajo de la grilla de productos).
    """

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        color_fondo = (body.get('color_fondo') or '').strip()
        if color_fondo and not re.fullmatch(r'#[0-9a-fA-F]{6}', color_fondo):
            return JsonResponse({'error': 'Color de fondo inválido.'}, status=400)

        config = ConfiguracionCatalogo.get_solo()
        pk = body.get('pk')
        if pk:
            banner = get_object_or_404(BannerKineticCatalogo, pk=pk, configuracion=config)
        else:
            if config.banners_kinetic.count() >= MAX_BANNERS_KINETIC:
                return JsonResponse({'error': f'Máximo {MAX_BANNERS_KINETIC} banners.'}, status=400)
            banner = BannerKineticCatalogo(configuracion=config)

        banner.titulo      = (body.get('titulo') or '').strip()[:120]
        banner.texto       = (body.get('texto') or '').strip()[:240]
        banner.color_fondo = color_fondo
        banner.cta_texto   = (body.get('cta_texto') or '').strip()[:40]
        banner.cta_url     = (body.get('cta_url') or '').strip()[:300]
        banner.activo      = bool(body.get('activo', True))
        banner.save()

        return JsonResponse({'ok': True, 'pk': banner.pk})


class CatalogoBannerKineticImagenAjax(LoginRequiredMixin, View):
    """POST (FormData, campos 'pk' + 'imagen') = subir/reemplazar la imagen de un banner de Kinetic ya creado."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        pk = request.POST.get('pk')
        banner = get_object_or_404(BannerKineticCatalogo, pk=pk, configuracion=ConfiguracionCatalogo.get_solo())

        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)

        archivo = comprimir_imagen_subida(archivo)

        if banner.imagen and os.path.isfile(banner.imagen.path):
            os.remove(banner.imagen.path)
        banner.imagen = archivo
        banner.save(update_fields=['imagen'])
        return JsonResponse({'ok': True, 'imagen_url': banner.imagen.url})

    def delete(self, request):
        """Quitar la imagen sin borrar el banner — vuelve a mostrarse como bloque de color sólido."""
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        banner = get_object_or_404(BannerKineticCatalogo, pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo())
        if banner.imagen and os.path.isfile(banner.imagen.path):
            os.remove(banner.imagen.path)
        banner.imagen = None
        banner.save(update_fields=['imagen'])
        return JsonResponse({'ok': True})


class CatalogoBannerKineticEliminarAjax(LoginRequiredMixin, View):
    """POST JSON {'pk': ...} — borra un banner de Kinetic y su imagen."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        banner = get_object_or_404(
            BannerKineticCatalogo, pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        if banner.imagen and os.path.isfile(banner.imagen.path):
            os.remove(banner.imagen.path)
        banner.delete()
        return JsonResponse({'ok': True})


class CatalogoBitacoraKineticGuardarAjax(LoginRequiredMixin, View):
    """Crea o edita una entrada de la bitacora operativa de Kinetic."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON invalido.'}, status=400)

        titulo = (body.get('titulo') or '').strip()
        if not titulo:
            return JsonResponse({'error': 'Escribi un titulo.'}, status=400)
        try:
            orden = max(0, int(body.get('orden') or 0))
        except (TypeError, ValueError):
            orden = 0

        config = ConfiguracionCatalogo.get_solo()
        pk = body.get('pk')
        if pk:
            entrada = get_object_or_404(EntradaBitacoraKineticCatalogo, pk=pk, configuracion=config)
        else:
            if config.bitacora_kinetic.count() >= MAX_BITACORA_KINETIC:
                return JsonResponse({'error': f'Maximo {MAX_BITACORA_KINETIC} entradas.'}, status=400)
            entrada = EntradaBitacoraKineticCatalogo(configuracion=config)

        entrada.codigo = (body.get('codigo') or '').strip()[:20]
        entrada.titulo = titulo[:100]
        entrada.texto = (body.get('texto') or '').strip()[:280]
        entrada.enlace_texto = (body.get('enlace_texto') or '').strip()[:40]
        entrada.url = (body.get('url') or '').strip()[:300]
        entrada.orden = orden
        entrada.activo = bool(body.get('activo', True))
        entrada.save()
        return JsonResponse({'ok': True, 'pk': entrada.pk})


class CatalogoBitacoraKineticEliminarAjax(LoginRequiredMixin, View):
    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON invalido.'}, status=400)
        entrada = get_object_or_404(
            EntradaBitacoraKineticCatalogo,
            pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        entrada.delete()
        return JsonResponse({'ok': True})


class CatalogoConsultaKineticGuardarAjax(LoginRequiredMixin, View):
    """Crea o edita una pregunta desplegable exclusiva de Kinetic."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON invalido.'}, status=400)

        pregunta = (body.get('pregunta') or '').strip()
        respuesta = (body.get('respuesta') or '').strip()
        if not pregunta or not respuesta:
            return JsonResponse({'error': 'Completa la pregunta y la respuesta.'}, status=400)
        try:
            orden = max(0, int(body.get('orden') or 0))
        except (TypeError, ValueError):
            orden = 0

        config = ConfiguracionCatalogo.get_solo()
        pk = body.get('pk')
        if pk:
            consulta = get_object_or_404(ConsultaKineticCatalogo, pk=pk, configuracion=config)
        else:
            if config.consultas_kinetic.count() >= MAX_CONSULTAS_KINETIC:
                return JsonResponse({'error': f'Maximo {MAX_CONSULTAS_KINETIC} consultas.'}, status=400)
            consulta = ConsultaKineticCatalogo(configuracion=config)

        consulta.pregunta = pregunta[:140]
        consulta.respuesta = respuesta[:700]
        consulta.orden = orden
        consulta.activo = bool(body.get('activo', True))
        consulta.save()
        return JsonResponse({'ok': True, 'pk': consulta.pk})


class CatalogoConsultaKineticEliminarAjax(LoginRequiredMixin, View):
    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON invalido.'}, status=400)
        consulta = get_object_or_404(
            ConsultaKineticCatalogo,
            pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        consulta.delete()
        return JsonResponse({'ok': True})


class CatalogoSeleccionEditorialGuardarAjax(LoginRequiredMixin, View):
    """Crea o edita una selección visual vinculada al catálogo real."""
    modelo = SeleccionEditorialCatalogo
    maximo = MAX_SELECCIONES_EDITORIAL
    textos = {'etiqueta': 32, 'titulo': 100, 'texto': 240}
    en_plural = 'selecciones'

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        tipo = body.get('tipo') or TipoSeleccionEditorial.CATEGORIA
        if tipo not in TipoSeleccionEditorial.values:
            return JsonResponse({'error': 'Tipo de selección inválido.'}, status=400)

        categoria = producto = None
        if tipo == TipoSeleccionEditorial.CATEGORIA:
            categoria = CategoriaProducto.objects.filter(pk=body.get('categoria'), activo=True).first()
            if not categoria:
                return JsonResponse({'error': 'Elegí una categoría.'}, status=400)
        else:
            producto = _productos_publicados_base().filter(pk=body.get('producto')).first()
            if not producto:
                return JsonResponse({'error': 'Elegí un producto publicado.'}, status=400)

        try:
            orden = max(0, int(body.get('orden') or 0))
        except (TypeError, ValueError):
            orden = 0

        config = ConfiguracionCatalogo.get_solo()
        pk = body.get('pk')
        if pk:
            seleccion = get_object_or_404(self.modelo, pk=pk, configuracion=config)
        else:
            if self.modelo.objects.filter(configuracion=config).count() >= self.maximo:
                return JsonResponse({'error': f'Máximo {self.maximo} {self.en_plural}.'}, status=400)
            seleccion = self.modelo(configuracion=config)

        seleccion.tipo = tipo
        seleccion.categoria = categoria
        seleccion.producto = producto
        for campo, largo in self.textos.items():
            setattr(seleccion, campo, (body.get(campo) or '').strip()[:largo])
        seleccion.orden = orden
        seleccion.activo = bool(body.get('activo', True))
        seleccion.save()
        return JsonResponse({'ok': True, 'pk': seleccion.pk})


class CatalogoSeleccionEditorialImagenAjax(LoginRequiredMixin, View):
    modelo = SeleccionEditorialCatalogo

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        seleccion = get_object_or_404(
            self.modelo,
            pk=request.POST.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        if os.path.splitext(archivo.name)[1].lower() not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)
        archivo = comprimir_imagen_subida(archivo)
        if seleccion.imagen and os.path.isfile(seleccion.imagen.path):
            os.remove(seleccion.imagen.path)
        seleccion.imagen = archivo
        seleccion.save(update_fields=['imagen'])
        return JsonResponse({'ok': True, 'imagen_url': seleccion.imagen.url})

    def delete(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)
        seleccion = get_object_or_404(
            self.modelo,
            pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        if seleccion.imagen and os.path.isfile(seleccion.imagen.path):
            os.remove(seleccion.imagen.path)
        seleccion.imagen = None
        seleccion.save(update_fields=['imagen'])
        return JsonResponse({'ok': True})


class CatalogoSeleccionEditorialEliminarAjax(LoginRequiredMixin, View):
    modelo = SeleccionEditorialCatalogo

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)
        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)
        seleccion = get_object_or_404(
            self.modelo,
            pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        if seleccion.imagen and os.path.isfile(seleccion.imagen.path):
            os.remove(seleccion.imagen.path)
        seleccion.delete()
        return JsonResponse({'ok': True})


class CatalogoColeccionImprentaGuardarAjax(CatalogoSeleccionEditorialGuardarAjax):
    """Colecciones con foto de Imprenta: mismas reglas que las selecciones de Editorial, en su propia tabla."""
    modelo = ColeccionImprentaCatalogo
    maximo = MAX_COLECCIONES_IMPRENTA
    textos = {'titulo': 60, 'texto': 120}
    en_plural = 'colecciones'


class CatalogoColeccionImprentaImagenAjax(CatalogoSeleccionEditorialImagenAjax):
    modelo = ColeccionImprentaCatalogo


class CatalogoColeccionImprentaEliminarAjax(CatalogoSeleccionEditorialEliminarAjax):
    modelo = ColeccionImprentaCatalogo


class CatalogoGaleriaImagenAjax(LoginRequiredMixin, View):
    """
    POST (FormData: 'imagen' + 'titulo' opcional) = agrega una foto nueva
    a la galería de /la-tienda/. A diferencia de los slides, no hace falta
    un paso previo para crear la fila — acá no hay ningún campo de texto
    obligatorio, así que foto y caption se cargan juntos en un solo paso.
    """

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        config = ConfiguracionCatalogo.get_solo()
        if config.galeria.count() >= MAX_GALERIA:
            return JsonResponse({'error': f'Máximo {MAX_GALERIA} fotos.'}, status=400)

        archivo = request.FILES.get('imagen')
        if not archivo:
            return JsonResponse({'error': 'No se recibió ningún archivo.'}, status=400)
        ext = os.path.splitext(archivo.name)[1].lower()
        if ext not in EXTENSIONES_PERMITIDAS:
            return JsonResponse({'error': 'Usá JPG, PNG o WEBP.'}, status=400)

        # Mismo criterio que las fotos de producto (ver productos/utils_imagenes.py):
        # comprimir siempre en vez de rechazar por tamaño — una foto de celular
        # sin comprimir puede pesar varios MB y el dueño no tiene por qué saber
        # que hay que "bajarle el peso" antes de subirla.
        archivo = comprimir_imagen_subida(archivo)

        imagen = ImagenInstitucional.objects.create(
            configuracion=config, titulo=(request.POST.get('titulo') or '').strip()[:100],
        )
        imagen.imagen = archivo
        imagen.save(update_fields=['imagen'])
        return JsonResponse({'ok': True, 'pk': imagen.pk, 'imagen_url': imagen.imagen.url})


class CatalogoGaleriaEliminarAjax(LoginRequiredMixin, View):
    """POST JSON {'pk': ...} — borra una foto de la galería y su archivo."""

    def post(self, request):
        if not chequear_permiso(request.user, 'editar_catalogo'):
            return JsonResponse({'error': 'Sin permiso.'}, status=403)

        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return JsonResponse({'error': 'JSON inválido.'}, status=400)

        imagen = get_object_or_404(
            ImagenInstitucional, pk=body.get('pk'), configuracion=ConfiguracionCatalogo.get_solo(),
        )
        if imagen.imagen and os.path.isfile(imagen.imagen.path):
            os.remove(imagen.imagen.path)
        imagen.delete()
        return JsonResponse({'ok': True})
