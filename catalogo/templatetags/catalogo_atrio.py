"""Plantilla Atrio: la forma de los nichos según las fotos del negocio (los colores están en catalogo/tintas.py)."""
from zlib import crc32

from django import template
from django.core.cache import cache

register = template.Library()

UNA_SEMANA = 7 * 24 * 3600


def _proporcion(imagen):
    """Ancho sobre alto de una foto. Se lee una sola vez de cada archivo y queda en la caché."""
    clave = f'catalogo:proporcion:{crc32(imagen.name.encode())}'
    valor = cache.get(clave)
    if valor is None:
        try:
            valor = imagen.width / imagen.height
        except (OSError, ValueError, TypeError, ZeroDivisionError):   # archivo borrado o dañado
            valor = 1
        cache.set(clave, valor, UNA_SEMANA)
    return valor


@register.simple_tag
def formato_fotos(productos):
    """
    Proporción de los nichos: apaisada, vertical o cuadrada según cómo saca
    las fotos cada negocio. Manda la mayoría; si están mezcladas, cuadrada.
    """
    fotos = [fotos[0].imagen for fotos in (p.imagenes.all() for p in list(productos)[:12]) if fotos]
    formas = [_proporcion(f) for f in fotos]
    if sum(f > 1.15 for f in formas) * 2 > len(formas):
        return '4 / 3'
    if sum(f < 0.87 for f in formas) * 2 > len(formas):
        return '4 / 5'
    return '1'
