"""Formato de precios del catálogo público.

`precio_venta` se guarda con 4 decimales (1100.0000). Impreso tal cual, el
visitante lee "$1100,0000"; y en los data-* del carrito la coma decimal del
locale hace que parseFloat() corte los centavos. Un filtro para cada uso:

`precio`       lo que LEE la persona: 1100 → "1.100" · 1284999.5 → "1.284.999,50".
               Los centavos aparecen solo si hay, igual que en carrito.js (fmt).
`precio_dato`  lo que lee JavaScript: siempre punto decimal y sin miles.
"""
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django import template

from core.templatetags.kai_formato import pesos

register = template.Library()


def _decimal(value):
    if value is None or value == '':
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return None


@register.filter(is_safe=True)
def precio(value):
    """1100.0000 -> '1.100' · 1284999.5 -> '1.284.999,50'. '' si no hay precio."""
    monto = _decimal(value)
    if monto is None:
        return ''
    monto = monto.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    return pesos(monto, 0 if monto == monto.to_integral_value() else 2)


@register.filter(is_safe=True)
def precio_dato(value):
    """1284999.5000 -> '1284999.5000' — para data-precio, con punto decimal."""
    monto = _decimal(value)
    return '' if monto is None else format(monto, 'f')
