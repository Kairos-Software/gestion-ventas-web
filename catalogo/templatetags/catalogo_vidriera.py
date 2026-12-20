"""Plantilla Vidriera: cómo se acomodan los productos en los estantes (los colores están en catalogo/tintas.py)."""
from django import template

register = template.Library()

CADA = 9   # un lugar doble cada tantos productos


@register.filter
def palabra_larga(texto):
    """Letras de la palabra más larga: con eso el CSS elige un cuerpo en el que ninguna se corte."""
    return max(map(len, str(texto or '').split()), default=0)


@register.simple_tag
def estantes(productos, parejo=False):
    """
    Un lugar por producto. Cada tantos, el primer destacado u oferta con foto
    ocupa el doble; `parejo` (búsquedas, filtros y órdenes) deja todos iguales
    para poder comparar.
    """
    productos = list(productos)
    # "Nuevo" avisa algo solo si la mayoría no lo es (recién cargado, lo es todo).
    nuevos = {p.pk for p in productos if p.es_nuevo}
    if len(nuevos) * 3 > len(productos):
        nuevos = set()
    dobles = set()
    if not parejo:
        for i in range(0, len(productos) - 4, CADA):
            doble = next((p.pk for p in productos[i:i + CADA] if p.imagenes.all() and (p.destacado or p.oferta_info)), None)
            dobles.add(doble)
    return [{'p': p, 'doble': p.pk in dobles, 'nuevo': p.pk in nuevos} for p in productos]
