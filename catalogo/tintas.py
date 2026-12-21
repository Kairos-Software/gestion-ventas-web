"""
Los colores de Imprenta (tintas), de Estuche (estuche), de Atrio (muros) y de
Ronda (mesa): los tonos que salen de los dos colores del negocio y las paletas
ya armadas que ofrece el panel.
"""

PAPEL = '#F4F5F1'

# (nombre, color principal, color secundario). El principal llena la portada,
# las ofertas y el pie; el secundario escribe y arma la estructura. La primera
# es la que usa la plantilla mientras el negocio no elige otra.
PALETAS = (
    ('Rojo y negro',     '#111827', '#B91C1C'),
    ('Dorado',           '#FFF2A0', '#5B5409'),
    ('Azul y amarillo',  '#FFD400', '#1E3A8A'),
    ('Blanco y negro',   '#FFFFFF', '#111111'),
    ('Violeta',          '#7C3AED', '#6330BB'),
    ('Verde y rosa',     '#FF7A8A', '#0C4A3E'),
)
COLOR_PRINCIPAL, COLOR_SECUNDARIO = PALETAS[0][1:]

# Estuche: el principal es la caja (por fuera) y el pie; el secundario, el
# forro de adentro, las ofertas y lo grabado en la tapa.
PALETAS_ESTUCHE = (
    ('Negro y rojo',          '#17161A', '#B3122A'),
    ('Dorado',                '#C9A13B', '#F3E1A6'),
    ('Azul noche y plata',    '#16213A', '#C3CAD3'),
    ('Verde inglés y crema',  '#1E3A2C', '#EADFC8'),
    ('Blanco y verde agua',   '#F2F3F0', '#1F7A6B'),
    ('Bordó y oro',           '#5B1020', '#D8B25A'),
    ('Grafito y amarillo',    '#2A2D31', '#F2C230'),
    ('Nogal y paño',          '#6A4428', '#2E5E4E'),
)
COLOR_CAJA, COLOR_FORRO = PALETAS_ESTUCHE[0][1:]

# Atrio: el principal son los muros; el secundario, los muros de contraste y los botones.
PALETAS_ATRIO = (
    ('Ocre y grafito',     '#DDA63A', '#1E2126'),
    ('Negro y rojo',       '#1B1D22', '#D8232A'),
    ('Piedra y cobalto',   '#C4C6C4', '#1D3FBB'),
    ('Terracota y noche',  '#B84E32', '#16263F'),
    ('Salvia y vino',      '#9FB3A4', '#5F1630'),
    ('Petróleo y arena',   '#17494D', '#F1C99A'),
    ('Rosa y verde',       '#E79A94', '#0F3D33'),
    ('Blanco y negro',     '#F1F1EE', '#141414'),
)
COLOR_MURO, COLOR_ACENTO = PALETAS_ATRIO[0][1:]

# Ronda: el principal es la mesa y el fondo; el secundario, la cerámica del plato giratorio.
PALETAS_RONDA = (
    ('Oliva y cielo',       '#4A5320', '#D3E3F3'),
    ('Berenjena y manteca', '#3B1B33', '#F6E7A8'),
    ('Cobalto y blanco',    '#1E3F8F', '#FFFFFF'),
    ('Negro y rojo',        '#17181B', '#D3202B'),
    ('Botella y lila',      '#12372A', '#D9C7F2'),
    ('Dorado',              '#F0C75E', '#4D3A08'),
    ('Durazno y bordó',     '#F3B9A8', '#6B1424'),
    ('Grafito y plata',     '#2B3036', '#DCE1E6'),
)
COLOR_MESA, COLOR_PLATO = PALETAS_RONDA[0][1:]


def a_rgb(color, respaldo):
    color = (color or '').strip().lstrip('#')
    if len(color) == 3:
        color = ''.join(c * 2 for c in color)
    try:
        return tuple(int(color[i:i + 2], 16) for i in (0, 2, 4)) if len(color) == 6 else a_rgb(respaldo, respaldo)
    except ValueError:
        return a_rgb(respaldo, respaldo)


def _hex(rgb):
    return '#' + ''.join(f'{round(c):02X}' for c in rgb)


def _luz(rgb):
    canales = [c / 255 for c in rgb]
    canales = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in canales]
    return 0.2126 * canales[0] + 0.7152 * canales[1] + 0.0722 * canales[2]


def contraste(a, b):
    claro, oscuro = sorted((_luz(a), _luz(b)), reverse=True)
    return (claro + 0.05) / (oscuro + 0.05)


def _mezcla(a, b, cuanto):
    return tuple(x + (y - x) * cuanto for x, y in zip(a, b))


def _gris(rgb):
    return max(rgb) - min(rgb) < 24


def _hasta_contrastar(color, fondo, hacia, minimo):
    """Acerca `color` a `hacia` lo justo para leerse sobre `fondo`."""
    for paso in range(41):
        candidato = tuple(round(c) for c in _mezcla(color, hacia, paso / 40))   # el color que va a salir, ya redondeado
        if contraste(candidato, fondo) >= minimo:
            return candidato
    return hacia


def tintas(principal='', secundario=''):
    """
    Los dos colores del negocio, como las dos tintas de una imprenta, más
    los tonos que salen de ellas. Cualquier par que elija el negocio tiene
    que poder leerse: cada tono de texto se ajusta hasta el contraste AA.
    """
    papel, negro = a_rgb(PAPEL, PAPEL), (12, 14, 14)
    t1 = _hasta_contrastar(a_rgb(secundario, COLOR_SECUNDARIO), papel, negro, 7)
    t2 = a_rgb(principal, COLOR_PRINCIPAL)
    sobre = tuple(a * b / 255 for a, b in zip(t1, t2))   # donde se pisan las dos tintas
    if contraste(negro, t2) >= contraste(papel, t2):
        sobre = _hasta_contrastar(sobre, t2, negro, 4.5)
    else:
        sobre = _hasta_contrastar(papel, t2, (255, 255, 255), 4.5)
    # Si las dos tintas se parecen, un botón en tinta 1 se pierde sobre la tinta 2.
    boton, boton_texto = (t1, papel) if contraste(t1, t2) >= 3 else (sobre, t2)
    # Un negro aclarado es un gris sucio: como texto pasa a papel y como fondo queda pleno.
    t2_t1, t2_claro = _hasta_contrastar(t2, t1, papel, 4.5), _mezcla(papel, t2, 0.55)
    if t2_t1 != t2 and _gris(t2_t1):
        t2_t1 = papel
    if _gris(t2_claro):
        t2_claro = t2
    return {
        'papel': _hex(papel),
        't1': _hex(t1),
        't2': _hex(t2),
        'sobre': _hex(sobre),                                        # texto sobre la tinta 2
        't2_papel': _hex(_hasta_contrastar(t2, papel, negro, 4.5)),  # tinta 2 como texto en papel
        'boton': _hex(boton),                                        # botón principal sobre la tinta 2
        'boton_texto': _hex(boton_texto),
        't2_t1': _hex(t2_t1),                                        # tinta 2 como texto en tinta 1
        't2_claro': _hex(t2_claro),                                  # fondo de algunas fotos
        # Borde de un botón en tinta 2 apoyado en el papel: si la tinta 2 es clara y se pierde, lo marca la tinta 1.
        't2_borde': _hex(t2 if contraste(t2, papel) >= 3 else t1),
    }


def _el_que_mas_se_lee(fondo, *colores):
    """Entre blanco y negro plenos, uno de los dos siempre llega al contraste AA."""
    return max(colores, key=lambda c: contraste(c, fondo))


def estuche(principal='', secundario=''):
    """
    Estuche: los tonos de la caja, el forro y la página a partir de los dos
    colores del negocio. Igual que en `tintas`, cualquier par que se elija
    tiene que poder leerse.
    """
    blanco, negro = (255, 255, 255), (0, 0, 0)
    caja, forro = a_rgb(principal, COLOR_CAJA), a_rgb(secundario, COLOR_FORRO)
    sobre_caja = _el_que_mas_se_lee(caja, blanco, negro)
    # Lo grabado en la tapa (y el botón sobre la caja): del color del forro si se
    # distingue; si no, blanco o negro, como un sello en seco.
    grabado = forro if contraste(forro, caja) >= 3 else sobre_caja
    # La página es clara, con apenas el reflejo del más oscuro de los dos:
    # los productos se ven con sus colores reales sea cual sea el estuche.
    base = min(caja, forro, key=_luz)
    fondo, tarjeta, mesa = (tuple(round(c) for c in _mezcla(blanco, base, cuanto)) for cuanto in (0.03, 0.07, 0.11))
    texto = _hasta_contrastar(base, mesa, negro, 10)
    marca = next((c for c in (caja, forro) if contraste(c, fondo) >= 4.5), texto)
    boton = next((c for c in (caja, forro) if contraste(c, fondo) >= 4.5), texto)
    cinta = next((c for c in (forro, caja) if contraste(c, tarjeta) >= 3), texto)
    return {
        'caja': _hex(caja),
        'caja_luz': _hex(_mezcla(caja, blanco, 0.16)),                    # el canto que recibe la luz
        'caja_sombra': _hex(_mezcla(caja, negro, 0.32)),                  # los lados en sombra
        'sobre_caja': _hex(sobre_caja),                                   # texto sobre la caja (el pie)
        'grabado': _hex(grabado),
        'grabado_texto': _hex(_el_que_mas_se_lee(grabado, blanco, negro)),
        'forro': _hex(forro),
        'forro_luz': _hex(_mezcla(forro, blanco, 0.14)),
        'forro_sombra': _hex(_mezcla(forro, negro, 0.38)),                # el fondo de cada hueco
        'sobre_forro': _hex(_el_que_mas_se_lee(forro, blanco, negro)),    # texto sobre el forro
        'sello': _hex(caja if contraste(caja, forro) >= 3 else _el_que_mas_se_lee(forro, blanco, negro)),   # lo grabado en el forro de la tapa
        'fondo': _hex(fondo),                                             # la página
        'tarjeta': _hex(tarjeta),                                         # detrás de cada producto
        'mesa': _hex(mesa),                                               # donde se apoya el estuche
        'texto': _hex(texto),
        'suave': _hex(_hasta_contrastar(_mezcla(texto, blanco, 0.45), mesa, texto, 4.6)),
        'marca': _hex(marca),                                             # el nombre del negocio arriba
        'boton': _hex(boton),
        'boton_texto': _hex(_el_que_mas_se_lee(boton, blanco, negro)),
        'cinta': _hex(cinta),                                             # la cinta de las ofertas
        'sobre_cinta': _hex(_el_que_mas_se_lee(cinta, blanco, negro)),
    }


def muros(principal='', secundario=''):
    """
    Atrio: los tonos del salón a partir de los dos colores del negocio. Igual
    que en `tintas`, cualquier par que se elija tiene que poder leerse.
    """
    blanco, negro = (255, 255, 255), (0, 0, 0)
    muro, acento = a_rgb(principal, COLOR_MURO), a_rgb(secundario, COLOR_ACENTO)
    sobre = blanco if contraste(blanco, muro) >= 4.5 else negro
    # El resto de la página es clara, con apenas un reflejo del más oscuro de los dos:
    # así los productos se ven con sus colores reales sea cual sea el muro.
    base = min(muro, acento, key=_luz)
    cal, nicho, reborde = (tuple(round(c) for c in _mezcla(blanco, base, cuanto)) for cuanto in (0.045, 0.1, 0.26))
    texto = _hasta_contrastar(base, nicho, negro, 11)
    boton = next((c for c in (acento, muro) if contraste(c, cal) >= 4.5), texto)
    cta = acento if contraste(acento, muro) >= 2 else sobre
    return {
        'muro': _hex(muro),
        'sobre': _hex(sobre),                                             # texto sobre el muro
        # El muro donde no le da el sol. Ahí también hay texto: con letra negra, la
        # sombra se aclara lo que haga falta (el 3D saca de acá cuán fuerte es el sol).
        'muro_sombra': _hex(_hasta_contrastar(tuple(c * 0.66 for c in muro), sobre, muro, 4.5)),
        'acento': _hex(acento),
        'sobre_acento': _hex(_el_que_mas_se_lee(acento, blanco, negro)),
        'cta': _hex(cta),                                                 # botón sobre el muro
        'cta_texto': _hex(_el_que_mas_se_lee(cta, blanco, negro)),
        'cal': _hex(cal),                                                 # la página
        'nicho': _hex(nicho),                                             # donde se apoya cada producto
        'reborde': _hex(reborde),                                         # la sombra del nicho
        'texto': _hex(texto),
        'suave': _hex(_hasta_contrastar(_mezcla(texto, blanco, 0.45), nicho, texto, 4.6)),
        'boton': _hex(boton),
        'boton_texto': _hex(_el_que_mas_se_lee(boton, blanco, negro)),
    }


def mesa(principal='', secundario=''):
    """
    Ronda: los tonos de la mesa servida a partir de los dos colores del
    negocio. Igual que en `tintas`, cualquier par que se elija tiene que
    poder leerse.
    """
    blanco, negro = (255, 255, 255), (0, 0, 0)
    fondo, plato = a_rgb(principal, COLOR_MESA), a_rgb(secundario, COLOR_PLATO)
    # El texto sobre la mesa toma el color del plato si se lee bien; si no, blanco o negro.
    sobre = plato if contraste(plato, fondo) >= 6 else _el_que_mas_se_lee(fondo, blanco, negro)
    mantel = tuple(round(c) for c in _mezcla(blanco, min(fondo, plato, key=_luz), 0.035))
    # Los platos donde va cada producto son siempre claros: la foto se funde con
    # ellos y tiene que conservar sus colores. Uno blanco no se vería en la página.
    # De un color fuerte queda apenas un matiz: un rojo aclarado sería rosa.
    loza = _mezcla(blanco, _mezcla(plato, fondo, 0.5), 0.13) if _luz(plato) < 0.5 else _mezcla(plato, blanco, 0.3)
    loza = _hasta_contrastar(loza, mantel, _mezcla(min(fondo, plato, key=_luz), negro, 0.3), 1.13)
    texto = _hasta_contrastar(min(fondo, plato, key=_luz), loza, negro, 10)
    boton = next((c for c in (fondo, plato) if contraste(c, mantel) >= 4.5), texto)
    cta = plato if contraste(plato, fondo) >= 2 else sobre
    return {
        'fondo': _hex(fondo),
        'sobre': _hex(sobre),                                             # texto sobre la mesa
        'mezcla': 'multiply' if _luz(sobre) > _luz(fondo) else 'screen',   # la foto de fondo solo puede ayudar a leer el texto
        'plato': _hex(plato),
        'letra': _hex(fondo if contraste(fondo, plato) >= 4.5 else _el_que_mas_se_lee(plato, blanco, negro)),   # lo escrito en el borde
        'cta': _hex(cta),                                                 # botón sobre la mesa
        'cta_texto': _hex(fondo if contraste(fondo, cta) >= 4.5 else _el_que_mas_se_lee(cta, blanco, negro)),
        'mantel': _hex(mantel),                                           # la página
        'loza': _hex(loza),
        'loza_sombra': _hex(_mezcla(loza, texto, 0.2)),
        'texto': _hex(texto),
        'suave': _hex(_hasta_contrastar(_mezcla(texto, blanco, 0.4), loza, texto, 4.6)),
        'boton': _hex(boton),
        'boton_texto': _hex(sobre if boton == fondo else _el_que_mas_se_lee(boton, blanco, negro)),
    }


def paletas():
    """Las paletas del panel, cada una con los tonos que va a mostrar el catálogo."""
    return [{'nombre': n, 'principal': p, 'secundario': s, 'tintas': tintas(p, s)} for n, p, s in PALETAS]


def paletas_estuche():
    return [{'nombre': n, 'principal': p, 'secundario': s, 'estuche': estuche(p, s)} for n, p, s in PALETAS_ESTUCHE]


def paletas_atrio():
    return [{'nombre': n, 'principal': p, 'secundario': s, 'muros': muros(p, s)} for n, p, s in PALETAS_ATRIO]


def paletas_ronda():
    return [{'nombre': n, 'principal': p, 'secundario': s, 'mesa': mesa(p, s)} for n, p, s in PALETAS_RONDA]
