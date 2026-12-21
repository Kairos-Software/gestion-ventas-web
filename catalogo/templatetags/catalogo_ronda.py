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


# Cuántos productos lleva cada tanda: una mesa de cinco (uno en el centro y dos a cada lado), una fila de cuatro, una mesa de tres
TANDAS = (5, 4, 3)


@register.simple_tag
def mesas(productos, parejo=False):
    """
    Los productos, por tandas: una mesa con un plato grande en el centro y los
    demás alrededor, o una fila de platos iguales. En el centro va un destacado
    u oferta con foto. `parejo` (búsquedas, filtros y órdenes) deja una sola
    fila, para poder comparar.
    """
    lugares, tandas, vuelta = estantes(productos, True), [], 0
    if parejo:
        return [{'centro': None, 'piezas': lugares}] if lugares else []
    while lugares:
        cuantos = TANDAS[vuelta % len(TANDAS)]
        if len(lugares) == cuantos + 1:
            cuantos -= 1                                    # que no quede un producto solo al final
        tanda, lugares, vuelta = lugares[:cuantos], lugares[cuantos:], vuelta + 1
        centro = None
        if len(tanda) in (3, 5):
            con_foto = [x for x in tanda if x['p'].imagenes.all()]
            centro = next((x for x in con_foto if x['p'].destacado or x['p'].oferta_info), con_foto[0] if con_foto else None)
        tandas.append({'centro': centro, 'piezas': [x for x in tanda if x is not centro]})
    return tandas


@register.simple_tag
def texto_del_borde(propio, avisos, nombre):
    """Lo que escribió el negocio en el editor del plato; si no, sus avisos (si entran en una vuelta) o su nombre."""
    junto = ' · '.join(a.texto.strip() for a in avisos)
    return propio or (junto if 0 < len(junto) <= 110 else nombre) or 'Catálogo'


@register.simple_tag
def sobre_color(color):
    """Estilo de un anuncio con color propio: el texto, en blanco o negro según cuál se lea."""
    fondo = a_rgb(color, '#FFFFFF')
    texto = max(((255, 255, 255), (0, 0, 0)), key=lambda c: contraste(c, fondo))
    return 'background:#{:02X}{:02X}{:02X};color:#{:02X}{:02X}{:02X}'.format(*fondo, *texto)
