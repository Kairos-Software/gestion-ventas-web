"""Piezas de la plantilla Imprenta: armado de pliegos y datos de la revista (los colores están en catalogo/tintas.py)."""
from django import template
from django.db.models import prefetch_related_objects

from .catalogo_formato import precio

register = template.Library()


# ── Pliegos ────────────────────────────────────────────────────────────

# Cada módulo llena filas completas en 12 columnas y también en 2 (celular):
# con cualquier cantidad de productos no queda ningún hueco.
_MODULOS = (('grande', 5), ('filas', 4), ('ancha', 3), ('grande-der', 5), ('filas', 4), ('ancha-der', 3))
_RESTO = {1: 'entera', 2: 'pares', 3: 'ancha', 4: 'filas'}


def _peso(p):
    tiene_foto = bool(p.imagenes.all())
    return (tiene_foto, bool(p.destacado), bool(p.oferta_info), bool(p.disponible_compra))


@register.simple_tag
def pliegos(productos, parejo=False):
    """
    Compone los productos en pliegos: los que eligió el negocio van
    grandes y en su orden; donde no eligió, el destacado u oferta con foto;
    y el resto a tamaño común. `parejo` (búsquedas, filtros y órdenes) deja
    todo igual para poder comparar.
    """
    productos = list(productos)
    # "Nuevo" avisa algo solo si la mayoría no lo es (recién cargado, lo es todo).
    nuevos = {p.pk for p in productos if p.es_nuevo}
    if len(nuevos) * 3 > len(productos):
        nuevos = set()

    def pieza(p, talla):
        # `largo`: la palabra más larga manda el cuerpo de letra cuando no hay foto.
        # `tinta`: el fondo de la segunda tinta queda para lo que dice algo (oferta o destacado).
        return {'p': p, 'talla': talla, 'nuevo': p.pk in nuevos, 'largo': max(map(len, p.nombre.split()), default=1),
                'tinta': talla != 'comun' or bool(p.oferta_info or p.destacado)}

    if parejo:
        return [{'tipo': 'parejo', 'piezas': [pieza(p, 'comun') for p in productos]}]
    elegidos = [p for p in productos if getattr(p, 'protagonista', False)]
    productos = [p for p in productos if not getattr(p, 'protagonista', False)]
    armado, vuelta = [], 0
    while elegidos or productos:
        tipo, n = _MODULOS[vuelta % len(_MODULOS)]
        vuelta += 1
        estrella = None
        if elegidos:
            if tipo == 'filas':
                continue
            if len(productos) < n - 1:
                tipo, n = 'entera', 1
            estrella = elegidos.pop(0)
            grupo, productos = productos[:n - 1], productos[n - 1:]
        else:
            if len(productos) < n:
                n = min(len(productos), 4)
                tipo = _RESTO[n]
            grupo, productos = productos[:n], productos[n:]
            if tipo.startswith(('grande', 'ancha')):
                estrella = max(grupo, key=_peso)
                grupo.remove(estrella)
        talla = {'entera': 'entera', 'pares': 'ancha'}.get(tipo, 'comun')
        piezas = [pieza(p, talla if not estrella else 'comun') for p in grupo]
        if estrella:
            piezas.insert(0, pieza(estrella, tipo.split('-')[0]))
        armado.append({'tipo': tipo, 'piezas': piezas})
    return armado


@register.simple_tag
def combos(paquetes):
    """Los combos con las fotos de sus componentes ya traídas (una sola consulta)."""
    paquetes = list(paquetes)
    if paquetes:
        prefetch_related_objects(paquetes, 'componentes__producto__imagenes')
    return paquetes


# ── Revista de la portada ──────────────────────────────────────────────

def _foto(p):
    fotos = list(p.imagenes.all())
    return fotos[0].imagen.url if fotos else ''


def _ficha(p):
    oferta = getattr(p, 'oferta_info', None)
    final = (oferta or {}).get('precio_final') or p.precio_venta
    return {
        'nombre': p.nombre,
        'precio': f'${precio(final)}' if final is not None else '',
        'sello': oferta['badge'] if oferta else '',
        'foto': _foto(p),
    }


@register.simple_tag(takes_context=True)
def revista(context):
    """Todo lo que se imprime en la revista 3D: sale de los datos del negocio."""
    config, protagonista = context['config_catalogo'], context.get('hero_producto')
    tapa = _ficha(protagonista) if protagonista else None
    if config.imprenta_tapa_imagen:   # foto propia: con el precio si hay un producto elegido, si no va sola
        tapa = {**(tapa or {'nombre': '', 'precio': '', 'sello': ''}), 'foto': config.imprenta_tapa_imagen.url}
    vistos, paginas = {getattr(protagonista, 'pk', None)}, []
    for lista in ('ofertas_destacadas_amplio', 'destacados_amplio', 'productos'):
        for p in context.get(lista) or []:
            if p.pk not in vistos and p.imagenes.all():
                vistos.add(p.pk)
                paginas.append(_ficha(p))
    return {
        'nombre': context['empresa'].nombre_comercial or 'Catálogo',
        'tapa': tapa,
        'paginas': paginas[:6],
        'categorias': [c['nombre'] for c in context.get('categorias') or []][:7],
        'tintas': context['tinta'],
    }
