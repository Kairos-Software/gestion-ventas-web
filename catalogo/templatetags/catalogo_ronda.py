"""Plantilla Ronda: lo que va escrito alrededor de los platos (los colores están en catalogo/tintas.py)."""
from django import template

from catalogo.tintas import a_rgb, contraste

from .catalogo_vidriera import estantes

register = template.Library()

VUELTA = 264      # largo del aro donde se escribe, en un plato de 100 × 100 (ver #rdAro en base.html)


def _ancho(letra):
    """Lo que ocupa cada signo de Unbounded, en cuerpos (medido en el navegador)."""
    if letra in '\u00a0 ·.,:;!¡|\'':
        return 0.29
    return 1.25 if letra == '%' else 0.88 if letra.isupper() else 0.8 if letra.isdigit() else 0.7


@register.inclusion_tag('catalogo/plantillas/kinetic/_borde.html')
def borde(texto, cuerpo=4.6):
    """
    Repite el texto las veces que entra en la vuelta completa y ajusta la
    letra para que la cierre (si es más largo que la vuelta, la achica).
    """
    texto = str(texto or '').strip()
    if texto.startswith('-') and texto.endswith('%'):
        texto = f'{texto[1:]} menos'                        # junto al punto, el signo menos no se entiende
    tramo = f'·\u00a0{texto}\u00a0'      # espacios fijos: un SVG descarta los comunes del final
    ancho = sum(map(_ancho, tramo))
    veces = max(1, int(VUELTA // (ancho * cuerpo)))
    return {'texto': tramo * veces, 'cuerpo': f'{min(cuerpo * 1.15, VUELTA / (veces * ancho)):.2f}', 'vuelta': VUELTA}


@register.simple_tag
def mesas(productos):
    """
    De cada seis productos, dos con foto (los destacados u ofertas, si hay) van
    en grande, primero y último: así la grilla cierra justa en 2, 3 y 4 columnas.
    """
    lugares, orden = estantes(productos, True), []
    for i in range(0, len(lugares), 6):
        seis = lugares[i:i + 6]
        con_foto = sorted((x for x in seis if x['p'].imagenes.all()), key=lambda x: not (x['p'].destacado or x['p'].oferta_info))[:2]
        if len(seis) == 6 and len(con_foto) == 2:
            primero, ultimo = con_foto
            primero['doble'] = ultimo['doble'] = True
            seis = [primero, *(x for x in seis if not x['doble']), ultimo]
        orden += seis
    return orden


@register.simple_tag
def texto_del_borde(avisos, nombre):
    """Los avisos del negocio o, si no hay o no entran en una vuelta, su nombre."""
    junto = ' · '.join(a.texto.strip() for a in avisos)
    return junto if 0 < len(junto) <= 110 else nombre or 'Catálogo'


@register.simple_tag
def sobre_color(color):
    """Estilo de un anuncio con color propio: el texto, en blanco o negro según cuál se lea."""
    fondo = a_rgb(color, '#FFFFFF')
    texto = max(((255, 255, 255), (0, 0, 0)), key=lambda c: contraste(c, fondo))
    return 'background:#{:02X}{:02X}{:02X};color:#{:02X}{:02X}{:02X}'.format(*fondo, *texto)
