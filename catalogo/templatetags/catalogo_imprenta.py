"""Piezas de la plantilla Imprenta: armado de las láminas y datos de la revista (los colores están en catalogo/tintas.py)."""
from string import ascii_uppercase

from django import template
from django.db.models import prefetch_related_objects

from catalogo.personalizacion import MAX_GRILLA, PAGINAS_AUTOMATICAS, url_foto

from .catalogo_formato import precio

register = template.Library()


# ── Láminas ────────────────────────────────────────────────────────────

POR_PLIEGO = 6      # uno se lleva la página entera y hasta cinco van en la lámina de enfrente
FOLIOS_POR_PAGINA = 4


def _peso(p):
    return (bool(p.imagenes.all()), bool(p.destacado), bool(p.oferta_info), bool(p.disponible_compra))


@register.simple_tag(takes_context=True)
def laminas(context, productos, pagina=1, parejo=False):
    """
    Compone los productos en pliegos de dos hojas: la estrella (los que eligió
    el negocio, en su orden; donde no eligió, el destacado u oferta con foto)
    y una lámina con los demás, cada uno con su letra. `parejo` (búsquedas,
    filtros y órdenes) respeta el orden que llega.
    """
    productos, pagina = list(productos), pagina or 1      # la sección de ofertas no se pagina
    # "Nuevo" avisa algo solo si la mayoría no lo es (recién cargado, lo es todo).
    nuevos = {p.pk for p in productos if p.es_nuevo}
    if len(nuevos) * 3 > len(productos):
        nuevos = set()

    def pieza(p, letra=''):
        # `largo`: la palabra más larga manda el cuerpo de letra cuando no hay foto.
        return {'p': p, 'letra': letra, 'nuevo': p.pk in nuevos, 'largo': max(map(len, p.nombre.split()), default=1)}

    elegidos = [] if parejo else [p for p in productos if getattr(p, 'protagonista', False)]
    resto = [p for p in productos if p not in elegidos]
    total, cuantos = len(productos), max(-(-len(productos) // POR_PLIEGO), len(elegidos))
    config = context['config_catalogo']
    de_mas = max(0, sum(bool(getattr(config, f'imprenta_destacado{n}_id')) for n in (1, 2, 3)) * 2 - FOLIOS_POR_PAGINA)
    folio = 2 + ((pagina - 1) * FOLIOS_POR_PAGINA + de_mas if pagina > 1 else 0)
    pliegos = []
    for i in range(cuantos):
        n = total // cuantos + (i < total % cuantos)      # reparto parejo: ninguno queda con uno solo
        if elegidos:
            estrella, grupo, resto = elegidos.pop(0), resto[:n - 1], resto[n - 1:]
        else:
            grupo, resto = resto[:n], resto[n:]
            estrella = grupo[0] if parejo else max(grupo, key=_peso)
            grupo.remove(estrella)
        estrella, letras = pieza(estrella), iter(ascii_uppercase)
        piezas = [pieza(p, next(letras) if p.imagenes.all() else '') for p in grupo]
        hojas = [{'tipo': 'estrella', 'pieza': estrella}]
        if piezas:
            hojas.append({'tipo': 'lamina', 'estrella': estrella, 'piezas': piezas, 'cortes': [x for x in piezas if x['letra']]})
            if i % 2:
                hojas.reverse()
        for hoja in hojas:
            hoja['folio'] = folio
            folio += 1
        pliegos.append(hojas)
    return pliegos


@register.simple_tag
def combos(paquetes):
    """Los combos con las fotos de sus componentes ya traídas (una sola consulta)."""
    paquetes = list(paquetes)
    if paquetes:
        prefetch_related_objects(paquetes, 'componentes__producto__imagenes')
    return paquetes


# ── Revista de la portada ──────────────────────────────────────────────

# Lo que trae cada página mientras el negocio no la arma a su gusto.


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
    """Todo lo que se imprime en la revista 3D: lo que armó el negocio y, donde no eligió, sus productos."""
    config, armado, protagonista = context['config_catalogo'], context['armado'], context.get('hero_producto')
    tapa = _ficha(protagonista) if protagonista else None
    if config.imprenta_tapa_imagen:   # foto propia: con el precio si hay un producto elegido, si no va sola
        tapa = {**(tapa or {'nombre': '', 'precio': '', 'sello': ''}), 'foto': config.imprenta_tapa_imagen.url}
    if tapa and not armado['precio']:
        tapa.update(precio='', sello='')

    elegidos = context.get('revista_elegidos') or {}
    vistos = {getattr(protagonista, 'pk', None), *elegidos}
    libres = []
    for lista in ('ofertas_destacadas_amplio', 'destacados_amplio', 'productos'):
        for p in context.get(lista) or []:
            if p.pk not in vistos and p.imagenes.all():
                vistos.add(p.pk)
                libres.append(p)

    def siguiente():
        return libres.pop(0) if libres else None

    pedidas = armado['paginas']
    vacia = {'producto': None, 'productos': [], 'foto': '', 'titulo': '', 'texto': ''}
    pedidas = pedidas + [{**vacia, 'tipo': tipo} for tipo in PAGINAS_AUTOMATICAS[len(pedidas):6 if len(pedidas) > 4 else 4]]
    paginas = []
    for pagina in pedidas:
        fichas = []
        if pagina['tipo'] == 'producto':
            fichas = [elegidos.get(pagina['producto']) or siguiente()]
        elif pagina['tipo'] == 'grilla':
            fichas = [elegidos[pk] for pk in pagina['productos'] if pk in elegidos]
            fichas += [siguiente() for _ in range(MAX_GRILLA - len(fichas))]
        paginas.append({
            'tipo': pagina['tipo'], 'fichas': [_ficha(p) for p in fichas if p],
            'foto': url_foto(pagina['foto']), 'titulo': pagina['titulo'], 'texto': pagina['texto'],
        })
    return {
        'nombre': armado['titulo'] or context['empresa'].nombre_comercial or 'Catálogo',
        'edicion': armado['edicion'],
        'frase': armado['frase'],
        'tapa': tapa,
        'paginas': paginas,
        'categorias': [c['nombre'] for c in context.get('categorias') or []][:7],
        'tintas': context['tinta'],
    }
