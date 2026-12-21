"""
Lo que cada negocio arma a su gusto en la revista de Imprenta y en el plato
de Ronda. Se guarda como un dato por plantilla en ConfiguracionCatalogo
(imprenta_revista y kinetic_plato).

Las funciones `limpiar_*` reciben lo que sea (lo que manda el panel, lo
guardado hace tiempo, nada) y devuelven siempre un dato completo y válido: lo
que falta o no se entiende queda en su valor de siempre, que es el automático.
"""
import re

from django.core.files.storage import default_storage

CARPETA_FOTOS = 'catalogo/personal/'
BORRADOR = 'catalogo_borrador'      # en la sesión de quien edita: lo que todavía no guardó (ver _borrador en views.py)

MAX_PIEZAS_PLATO = 7
MAX_PAGINAS_REVISTA = 6
MAX_GRILLA = 4

TIPOS_PAGINA = (
    ('producto', 'Un producto en grande'),
    ('grilla',   'Cuatro productos'),
    ('indice',   'Las categorías'),
    ('foto',     'Una foto con un texto'),
)
# Con qué se llena cada hoja que el negocio no tocó.
PAGINAS_AUTOMATICAS = ('indice', 'producto', 'producto', 'grilla', 'producto', 'producto')
MATERIALES_PLATO = (
    ('loza',   'Loza'),
    ('piedra', 'Piedra'),
    ('madera', 'Madera'),
    ('metal',  'Metal'),
)
GIROS_PLATO = (
    ('normal', 'Gira'),
    ('lento',  'Gira despacio'),
    ('quieto', 'Quieto'),
)
# Las partes de la página que se pueden apagar o titular distinto: (código, qué es, título de siempre,
# dónde está en la página, para que la vista previa vaya ahí).
# Los productos no se apagan: son el catálogo.
SIEMPRE = ('laminas', 'productos')
SECCIONES_IMPRENTA = (
    ('cupones', 'Cupones de oferta', 'Cupones para recortar', '.im-cuponera'),
    ('laminas', 'Productos',         'Todo el catálogo',      '.im-titulo--catalogo'),
    ('combos',  'Combos',            'Combos',                '#imCombos'),
    ('carta',   'Quiénes somos',     'Quiénes somos',         '.im-carta'),
    ('pedido',  'Cómo se pide',      'Cómo se pide',          '.im-planilla'),
)
SECCIONES_RONDA = (
    ('ofertas',   'Ofertas',       'Ofertas de hoy',      '.rd-ofertas'),
    ('productos', 'Productos',     'Todos los productos', '#kcCatalogo'),
    ('combos',    'Combos',        'Combos',              '#rdCombos'),
    ('historia',  'Quiénes somos', 'Quiénes somos',       '.rd-historia'),
    ('pedido',    'Cómo se pide',  'Cómo se pide',        '.rd-pasos'),
)


def _texto(valor, largo):
    return ' '.join(str(valor).split())[:largo] if isinstance(valor, (str, int, float)) else ''


def _id(valor):
    try:
        numero = int(valor)
    except (TypeError, ValueError):
        return None
    return numero if 0 < numero < 2 ** 62 else None


def _opcion(valor, opciones):
    codigos = [codigo for codigo, *_ in opciones]
    return valor if valor in codigos else codigos[0]


def _si(dato, clave):
    """Prendido, salvo que el negocio lo haya apagado."""
    return dato.get(clave, True) is not False


def _foto(valor):
    """Solo fotos subidas desde este editor: nunca otro archivo del sistema."""
    return valor if isinstance(valor, str) and re.fullmatch(re.escape(CARPETA_FOTOS) + r'[\w-]+\.(jpg|png)', valor) else ''


def _lista(valor):
    return [x for x in valor if isinstance(x, dict)] if isinstance(valor, list) else []


def _secciones(dato, secciones):
    dato = dato if isinstance(dato, dict) else {}
    limpias = {}
    for codigo, _, titulo, _ in secciones:
        propia = dato.get(codigo) if isinstance(dato.get(codigo), dict) else {}
        elegido = _texto(propia.get('titulo'), 40)
        limpias[codigo] = {'ver': codigo in SIEMPRE or _si(propia, 'ver'), 'titulo': elegido, 'rotulo': elegido or titulo}
    return limpias


def limpiar_revista(dato):
    dato = dato if isinstance(dato, dict) else {}
    paginas = []
    for p in _lista(dato.get('paginas'))[:MAX_PAGINAS_REVISTA]:
        productos = p.get('productos') if isinstance(p.get('productos'), list) else []
        paginas.append({
            'tipo': _opcion(p.get('tipo'), TIPOS_PAGINA),
            'producto': _id(p.get('producto')),
            'productos': [pk for pk in map(_id, productos[:MAX_GRILLA]) if pk],
            'foto': _foto(p.get('foto')),
            'titulo': _texto(p.get('titulo'), 40),
            'texto': _texto(p.get('texto'), 160),
        })
    return {
        'titulo': _texto(dato.get('titulo'), 40),
        'edicion': _texto(dato.get('edicion'), 40),
        'frase': _texto(dato.get('frase'), 60),
        'precio': _si(dato, 'precio'),
        'paginas': paginas,
        'secciones': _secciones(dato.get('secciones'), SECCIONES_IMPRENTA),
    }


def limpiar_plato(dato):
    dato = dato if isinstance(dato, dict) else {}
    piezas = []
    for p in _lista(dato.get('piezas'))[:MAX_PIEZAS_PLATO]:
        pieza = {'producto': _id(p.get('producto')), 'foto': _foto(p.get('foto'))}
        if pieza['producto'] or pieza['foto']:
            piezas.append(pieza)
    return {
        'piezas': piezas,
        'borde': _texto(dato.get('borde'), 60),
        'material': _opcion(dato.get('material'), MATERIALES_PLATO),
        'giro': _opcion(dato.get('giro'), GIROS_PLATO),
        'arriba': _si(dato, 'arriba'),
        'precio': _si(dato, 'precio'),
        'secciones': _secciones(dato.get('secciones'), SECCIONES_RONDA),
    }


def para_el_editor(config):
    """Lo que usa el editor del panel: lo guardado y todo lo que se puede elegir."""
    revista, plato = limpiar_revista(config.imprenta_revista), limpiar_plato(config.kinetic_plato)

    def partes(secciones):
        return [{'codigo': codigo, 'que_es': que_es, 'titulo': titulo, 'mira': mira, 'siempre': codigo in SIEMPRE}
                for codigo, que_es, titulo, mira in secciones]

    return {
        'revista': revista,
        'plato': plato,
        'fotos': {ruta: url_foto(ruta) for ruta in fotos_usadas(revista, plato)},
        'tipos': TIPOS_PAGINA,
        'automaticas': PAGINAS_AUTOMATICAS,
        'materiales': MATERIALES_PLATO,
        'giros': GIROS_PLATO,
        'maxPiezas': MAX_PIEZAS_PLATO,
        'maxGrilla': MAX_GRILLA,
        'secciones': {'revista': partes(SECCIONES_IMPRENTA), 'plato': partes(SECCIONES_RONDA)},
    }


def url_foto(ruta):
    return default_storage.url(ruta) if ruta else ''


def fotos_usadas(*datos):
    """Las rutas de todas las fotos propias que aparecen en estos datos."""
    return {p['foto'] for dato in datos for p in (dato or {}).get('paginas', []) + (dato or {}).get('piezas', []) if p.get('foto')}
