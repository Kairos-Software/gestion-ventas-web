/* Plantilla Vidriera: la persiana, los productos apoyados en los estantes, el
   alero, el buscador y el mostrador. La chapa se dibuja en lumina-persiana.js;
   si el equipo no puede con eso, queda la de CSS y todo lo demás anda igual. */
(function () {
    'use strict';

    var raiz = document.documentElement;
    var quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Dentro del panel de configuración: el marco es tan alto como la página, así que
    // el alto de pantalla es uno fijo (igual en lumina.css) y la persiana queda quieta.
    var enmarcada = window.self !== window.top;
    if (enmarcada) raiz.classList.add('vd-enmarcada');
    var conRecorrido = window.matchMedia('(min-height: 34.01em)');    // si no, la portada no queda fija (igual en lumina.css)
    function tope(n) { return Math.max(0, Math.min(1, n)); }

    /* ── Productos ──────────────────────────────────────────────────────
       Foto con fondo claro: se funde con la pared y el producto se apoya en el
       estante (se descuenta el aire que trae la foto). Foto con fondo propio: va
       como una lámina parada. Si no se puede leer (otro dominio), queda tal cual. */
    var LADO = 80, ENTRA = 1.9;
    function mirar(img) {
        var c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
        var escala = LADO / Math.max(img.naturalWidth, img.naturalHeight);
        var a = c.width = Math.max(4, Math.round(img.naturalWidth * escala)), b = c.height = Math.max(4, Math.round(img.naturalHeight * escala));
        x.fillStyle = '#fff';
        x.fillRect(0, 0, a, b);
        x.drawImage(img, 0, 0, a, b);
        var p = x.getImageData(0, 0, a, b).data;
        function claro(i, j) {
            var k = (j * a + i) * 4, menor = Math.min(p[k], p[k + 1], p[k + 2]);
            return menor > 234 && Math.max(p[k], p[k + 1], p[k + 2]) - menor < 14;
        }
        var borde = 0, claros = 0, i, j;
        for (i = 0; i < a; i++) { borde += 2; claros += claro(i, 0) + claro(i, b - 1); }
        for (j = 0; j < b; j++) { borde += 2; claros += claro(0, j) + claro(a - 1, j); }
        // El producto puede tocar un borde: mandan las esquinas.
        if (claro(0, 0) + claro(a - 1, 0) + claro(0, b - 1) + claro(a - 1, b - 1) < 3 || claros / borde < 0.35) return null;
        var m = { izq: a, der: 0, sup: b, inf: 0 };
        for (j = 0; j < b; j++) for (i = 0; i < a; i++) if (!claro(i, j)) {
            m.izq = Math.min(m.izq, i);
            m.der = Math.max(m.der, i + 1);
            m.sup = Math.min(m.sup, j);
            m.inf = Math.max(m.inf, j + 1);
        }
        if (m.der <= m.izq) return null;
        return { izq: m.izq / a, der: m.der / a, sup: m.sup / b, inf: m.inf / b };
    }
    function acomodar(img) {
        var m = img.vdMedida, caja = img.parentNode;
        if (!m || !img.offsetWidth) return;
        var borde = getComputedStyle(caja), ancho = caja.clientWidth - parseFloat(borde.paddingLeft) - parseFloat(borde.paddingRight);
        var s = Math.min(ancho * 0.9 / (img.offsetWidth * (m.der - m.izq)), caja.clientHeight / (img.offsetHeight * (m.inf - m.sup)), ENTRA);
        img.style.setProperty('--x', ((0.5 - (m.izq + m.der) / 2) * s * 100).toFixed(2) + '%');
        img.style.setProperty('--y', ((1 - m.inf) * s * 100).toFixed(2) + '%');
        img.style.setProperty('--s', s.toFixed(3));
        var huella = Math.round(img.offsetWidth * (m.der - m.izq) * s);
        caja.style.setProperty('--huella', huella + 'px');
        // En un lugar doble se repite, como en el estante de un negocio.
        if (!caja.parentNode.classList.contains('vd-lugar--doble')) return;
        var entran = Math.min(4, Math.floor(ancho * 0.94 / (huella * 1.06)));
        caja.querySelectorAll('.vd-igual').forEach(function (c) { c.remove(); });
        caja.style.setProperty('--corre', 0);
        var izquierda = img.offsetLeft, corre = -(Math.max(1, entran) - 1) * huella * 0.53;
        for (var n = 1; n < entran; n++) {
            var otra = img.cloneNode();
            otra.className = 'vd-igual';
            otra.alt = '';
            otra.style.left = izquierda + corre + n * huella * 1.06 + 'px';
            caja.appendChild(otra);
        }
        caja.style.setProperty('--corre', corre);
        caja.style.setProperty('--huella', Math.round(huella * Math.max(1, entran) * 1.03) + 'px');
    }
    var fotos = Array.prototype.slice.call(document.querySelectorAll('[data-prod] img'));
    fotos.forEach(function (img) {
        function lista() {
            try {
                img.vdMedida = mirar(img);
                if (img.vdMedida) acomodar(img); else img.parentNode.classList.add('vd-prod--lamina');
            } catch (e) { /* foto de otro dominio */ }
            img.parentNode.classList.add('vd-prod--lista');
        }
        if (img.complete && img.naturalWidth) lista();
        else img.addEventListener('load', lista, { once: true });
    });

    /* ── Persiana ─────────────────────────────────────────────────────── */
    // La letra más grande que entra: prueba de 1 a 4 renglones lo más parejos posible.
    var regla = document.createElement('canvas').getContext('2d');
    function componer(texto, ancho, alto) {
        var palabras = texto.trim().split(/\s+/), mejor = { cuerpo: 0, lineas: [texto] };
        regla.font = '100px Shrikhand, cursive';
        var total = regla.measureText(palabras.join(' ')).width;
        for (var n = 1; n <= Math.min(4, palabras.length); n++) {
            for (var holgura = 1; holgura < 1.6; holgura += 0.06) {
                var lineas = [''], meta = total / n * holgura;
                palabras.forEach(function (w) {
                    var ultima = lineas[lineas.length - 1], junto = ultima ? ultima + ' ' + w : w;
                    if (ultima && regla.measureText(junto).width > meta) lineas.push(w); else lineas[lineas.length - 1] = junto;
                });
                if (lineas.length > n) continue;
                var largo = Math.max.apply(null, lineas.map(function (l) { return regla.measureText(l).width; }));
                var cuerpo = Math.min(ancho / largo * 100, alto / (lineas.length * 1.02 + 0.24));
                if (cuerpo > mejor.cuerpo) mejor = { cuerpo: cuerpo, lineas: lineas };
                break;
            }
        }
        return mejor;
    }
    // Las letras van en el canal rojo y su filete en el verde: el color lo pone la chapa.
    function pintura(texto, W, alto, dpr) {
        var k = Math.min(dpr, 2048 / W), c = document.createElement('canvas'), x = c.getContext('2d');
        c.width = Math.round(W * k);
        c.height = Math.round(alto * k);
        x.scale(k, k);
        x.fillStyle = '#000';
        x.fillRect(0, 0, W, alto);
        x.globalCompositeOperation = 'lighter';
        x.textAlign = 'center';
        x.font = texto.cuerpo + 'px Shrikhand, cursive';
        var paso = texto.cuerpo * 1.02, y0 = alto - texto.cuerpo * 0.24 - (texto.lineas.length - 1) * paso;
        function letras(color, corre) {
            x.fillStyle = color;
            texto.lineas.forEach(function (l, i) { x.fillText(l, W / 2 + corre, y0 + i * paso + corre); });
        }
        for (var d = Math.ceil(texto.cuerpo * 0.055); d > 0; d--) letras('#0f0', d);
        letras('#f00', 0);
        return c;
    }
    function colores() {
        var e = getComputedStyle(raiz);
        return { chapa: e.getPropertyValue('--chapa').trim(), letra: e.getPropertyValue('--letra').trim(), relieve: e.getPropertyValue('--relieve').trim() };
    }

    function Persiana(el) {
        var yo = this, local = el.parentNode, titulo = el.querySelector('[data-pintado]'), modo = el.dataset.persiana;
        var reposo = 0, lienzo = null, gl = null, pedida = false, luz = 0.35, W, H;
        var valor = null, meta = 0, entrada = 0;

        this.colorear = function () { if (gl) { gl.colores(colores()); pedir(); } };
        function medir() {
            W = el.clientWidth;
            H = el.clientHeight;
            if (!W || !H) return;
            reposo = modo === 'abre' ? parseFloat(getComputedStyle(local).getPropertyValue('--reposo')) : 0;
            var paso = Math.max(17, Math.min(30, W / 52)), m = { paso: paso, radio: paso * 1.25, barra: paso * 1.15 };
            m.altoPintura = H * (1 - reposo) - m.barra - m.radio * 0.9;
            var texto = componer(titulo.textContent, W * (W < 700 ? 0.9 : 0.8), m.altoPintura * 0.9);
            titulo.style.fontSize = texto.cuerpo * 0.96 + 'px';
            if (lienzo === null) {
                lienzo = document.createElement('canvas');
                lienzo.setAttribute('aria-hidden', 'true');
                gl = window.VidrieraPersiana && window.VidrieraPersiana(lienzo);
                if (gl) {
                    el.insertBefore(lienzo, el.firstChild);
                    el.classList.add('vd-gl');
                    lienzo.addEventListener('webglcontextlost', function () { el.classList.remove('vd-gl'); lienzo.remove(); gl = null; });
                }
            }
            if (gl) {
                var dpr = Math.min(window.devicePixelRatio || 1, W < 700 ? 2 : 1.75);
                gl.preparar(W, H, dpr, m, pintura(texto, W, m.altoPintura, dpr), colores());
            }
            calcular();
            if (valor === null || enmarcada) valor = meta;
            pedir();
        }
        function calcular() {
            var alto = window.innerHeight;
            if (modo === 'abre') {
                var frente = el.closest('.vd-frente'), p = 0;
                if (frente && !enmarcada && !quieto && conRecorrido.matches) {
                    var sobra = frente.offsetHeight - frente.firstElementChild.offsetHeight;
                    if (sobra > 40) p = tope((alero.offsetHeight - frente.getBoundingClientRect().top) / (sobra * 0.9));
                }
                if (local.querySelector('.vd-alto :focus-visible')) p = 1;      // con teclado o control remoto: que se vea lo que está en foco
                meta = reposo + (0.93 - reposo) * p;
            } else if (modo === 'cierra' && !enmarcada && !quieto) {
                var r = el.getBoundingClientRect();
                meta = 0.82 * (1 - tope((alto - r.top) / (r.height * 1.02)));
            } else meta = 0;
        }
        function pedir() { if (!pedida) { pedida = true; requestAnimationFrame(cuadro); } }
        var antes = 0;
        function cuadro(t) {
            pedida = false;
            var dt = Math.min(0.05, (t - antes) / 1000 || 0.016), sigue = false;
            antes = t;
            if (entrada) {                                   // dos tirones, como se levanta a mano
                var k = (t - entrada) / 1500;
                if (k >= 1) { entrada = 0; valor = meta; } else {
                    var a = tope(k / 0.42), b = tope((k - 0.38) / 0.62);
                    valor = meta * (0.4 * (1 - Math.pow(1 - a, 3)) + 0.6 * (1 - Math.pow(1 - b, 3) * Math.cos(b * 5.2)));
                    sigue = true;
                }
            } else if (Math.abs(meta - valor) > 0.0006 && !quieto) {
                valor += (meta - valor) * (1 - Math.exp(-dt * 11));
                sigue = true;
            } else valor = meta;
            if (Math.abs(puntero - luz) > 0.002) { luz += (puntero - luz) * (1 - Math.exp(-dt * 5)); sigue = true; }
            local.style.setProperty('--abierta', valor.toFixed(4));
            if (gl) gl.dibujar(H * (1 - valor), luz);
            if (sigue) pedir(); else antes = 0;
        }
        this.abrir = function () { valor = 0; entrada = performance.now(); pedir(); };
        this.cerrada = function () { valor = 0; };
        this.mover = function () { if (H) { calcular(); if (Math.abs(meta - valor) > 0.0006) pedir(); } };
        this.alumbrar = pedir;
        this.medir = medir;
        this.modo = modo;
        new MutationObserver(medir).observe(titulo, { childList: true, characterData: true, subtree: true });   // el panel cambia el título en vivo
        var ancho = 0, altura = 0;
        new ResizeObserver(function () {
            if (!letraLista || (el.clientWidth === ancho && el.clientHeight === altura)) return;
            ancho = el.clientWidth;
            altura = el.clientHeight;
            yo.medir();
        }).observe(el);
    }

    var alero = document.getElementById('vdAlero'), puntero = 0.35, letraLista = false;
    function medirAlero() {
        raiz.style.setProperty('--alero', alero.offsetHeight + 'px');
        raiz.style.setProperty('--cartel', alero.firstElementChild.offsetHeight + 'px');
    }
    medirAlero();
    var persianas = Array.prototype.map.call(document.querySelectorAll('[data-persiana]'), function (el) { return new Persiana(el); });
    var primera = persianas.filter(function (p) { return p.modo === 'abre'; })[0];
    document.fonts.load('20px Shrikhand').catch(function () {}).then(function () {
        letraLista = true;
        medirAlero();
        persianas.forEach(function (p) { p.medir(); });
        window.vdLista = true;
        if (!primera) raiz.classList.remove('vd-bajada');
        if (!primera || !raiz.classList.contains('vd-bajada')) return;
        // Se levanta cuando ya hay algo para mostrar, y una sola vez por visita.
        primera.cerrada();
        var fotosFrente = fotos.filter(function (f) { return f.closest('.vd-piezas, .vd-fachada'); });
        var listas = Promise.all(fotosFrente.map(function (f) { return f.decode().catch(function () {}); }));
        Promise.race([listas, new Promise(function (r) { setTimeout(r, 1200); })]).then(function () {
            raiz.classList.remove('vd-bajada');
            primera.abrir();
            try { sessionStorage.setItem('vd_abierto', '1'); } catch (e) { /* modo privado */ }
        });
    });
    window.addEventListener('resize', function () { medirAlero(); fotos.forEach(acomodar); persianas.forEach(function (p) { p.mover(); }); });
    ['focusin', 'focusout'].forEach(function (e) { document.addEventListener(e, function () { setTimeout(function () { persianas.forEach(function (p) { p.mover(); }); }); }); });
    if (!quieto) window.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse') return;
        puntero = e.clientX / window.innerWidth;
        persianas.forEach(function (p) { p.alumbrar(); });
    }, { passive: true });
    window.addEventListener('catalogo:tonos', function () { persianas.forEach(function (p) { p.colorear(); }); });

    window.addEventListener('load', function () { setTimeout(function () { raiz.classList.add('vd-suave'); }, 300); });

    /* ── Alero: al bajar queda solo el toldo ──────────────────────────── */
    var yPrevio = window.scrollY;
    window.addEventListener('scroll', function () {
        persianas.forEach(function (p) { p.mover(); });
        var y = window.scrollY, baja = y > yPrevio + 4, sube = y < yPrevio - 4;
        if (!baja && !sube) return;
        yPrevio = y;
        alero.classList.toggle('vd-esconde', baja && y > window.innerHeight * 0.6 && !alero.classList.contains('vd-busca'));
    }, { passive: true });
    alero.addEventListener('focusin', function () { alero.classList.remove('vd-esconde'); });
    var abierto = document.querySelector('.vd-gajo--abierto');
    if (abierto) abierto.parentNode.scrollLeft = abierto.offsetLeft - 24;

    /* ── Ofertas y fotos del negocio ──────────────────────────────────── */
    document.querySelectorAll('[data-carrusel]').forEach(function (caja) {
        var pista = caja.querySelector('[data-pista]'), botones = caja.querySelectorAll('[data-mover]');
        function estado() {
            var sobra = pista.scrollWidth > pista.clientWidth + 8;
            botones.forEach(function (b) {
                b.hidden = !sobra;
                b.disabled = Number(b.dataset.mover) < 0 ? pista.scrollLeft < 8 : pista.scrollLeft + pista.clientWidth > pista.scrollWidth - 8;
            });
        }
        botones.forEach(function (b) {
            b.addEventListener('click', function () {
                var paso = pista.children[0].getBoundingClientRect().width;
                pista.scrollBy({ left: Number(b.dataset.mover) * paso * Math.max(1, Math.floor(pista.clientWidth / paso) - 1), behavior: quieto ? 'auto' : 'smooth' });
            });
        });
        pista.addEventListener('focusin', function (e) {      // con el teclado o el control remoto, la pieza enfocada queda entera a la vista
            var pieza = Array.prototype.find.call(pista.children, function (x) { return x.contains(e.target); });
            if (!pieza || !e.target.matches(':focus-visible')) return;
            var q = pieza.getBoundingClientRect(), z = pista.getBoundingClientRect();
            if (q.left < z.left - 1 || q.right > z.right + 1) pieza.scrollIntoView({ block: 'nearest', inline: 'start', behavior: quieto ? 'auto' : 'smooth' });
        });
        pista.addEventListener('scroll', estado, { passive: true });
        window.addEventListener('resize', estado);
        window.addEventListener('load', estado);
        estado();
    });

    /* ── Ficha de producto ────────────────────────────────────────────── */
    document.querySelectorAll('[data-galeria]').forEach(function (escena) {
        var pista = escena.querySelector('[data-pista]'), minis = escena.querySelectorAll('[data-foto]');
        if (!minis.length) return;
        minis.forEach(function (b) {
            b.addEventListener('click', function () { pista.scrollTo({ left: Number(b.dataset.foto) * pista.clientWidth, behavior: quieto ? 'auto' : 'smooth' }); });
        });
        pista.addEventListener('scroll', function () {
            var n = Math.round(pista.scrollLeft / pista.clientWidth);
            minis.forEach(function (b, i) { if (i === n) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
        }, { passive: true });
    });
    // variantes.js marca la opción elegida con una clase; acá se avisa también al lector de pantalla.
    document.querySelectorAll('[data-variante-tipo]').forEach(function (grupo) {
        grupo.addEventListener('click', function () {
            grupo.querySelectorAll('[data-variante-opcion]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.classList.contains('kc-variante-activa'))); });
        });
    });

    /* ── Buscador ─────────────────────────────────────────────────────── */
    var form = document.getElementById('vdBuscar'), campo = document.getElementById('vdBuscarCampo');
    var lista = document.getElementById('vdSugerencias'), lupa = document.getElementById('vdLupa');
    var turnoBusqueda = 0, demora;
    function abrirLista(si) {
        lista.hidden = !si;
        campo.setAttribute('aria-expanded', String(si));
        if (!si) campo.removeAttribute('aria-activedescendant');
    }
    function mostrar(resultados) {
        lista.textContent = '';
        resultados.forEach(function (r, i) {
            var a = document.createElement('a'), nombre = document.createElement('span'), valor = document.createElement('b');
            a.href = r.url;
            a.id = 'vdSug' + i;
            a.setAttribute('role', 'option');
            a.tabIndex = -1;
            if (r.imagen) { var im = document.createElement('img'); im.src = r.imagen; im.alt = ''; a.appendChild(im); } else a.appendChild(document.createElement('i'));
            nombre.textContent = r.nombre;
            valor.textContent = r.precio;
            a.appendChild(nombre);
            a.appendChild(valor);
            lista.appendChild(a);
        });
        abrirLista(resultados.length > 0);
    }
    campo.addEventListener('input', function () {
        clearTimeout(demora);
        var q = campo.value.trim(), turno = ++turnoBusqueda;
        if (q.length < 2) { abrirLista(false); return; }
        demora = setTimeout(function () {
            fetch(window.KC_URLS.buscarSugerencias + '?q=' + encodeURIComponent(q)).then(function (r) { return r.json(); }).then(function (j) {
                if (turno === turnoBusqueda) mostrar(j.resultados || []);
            }).catch(function () { abrirLista(false); });
        }, 180);
    });
    campo.addEventListener('keydown', function (e) {
        var ops = Array.prototype.slice.call(lista.children), i = ops.findIndex(function (o) { return o.getAttribute('aria-selected') === 'true'; });
        if (e.key === 'Escape') { abrirLista(false); if (alero.classList.contains('vd-busca')) { cerrarLupa(); lupa.focus(); } return; }
        if (lista.hidden) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (ops[i]) ops[i].removeAttribute('aria-selected');
            i = (i + (e.key === 'ArrowDown' ? 1 : -1) + ops.length + (i < 0 && e.key === 'ArrowUp' ? 1 : 0)) % ops.length;
            ops[i].setAttribute('aria-selected', 'true');
            ops[i].scrollIntoView({ block: 'nearest' });
            campo.setAttribute('aria-activedescendant', ops[i].id);
        } else if (e.key === 'Enter' && ops[i]) { e.preventDefault(); window.location.href = ops[i].href; }
    });
    form.addEventListener('focusout', function (e) { if (!form.contains(e.relatedTarget)) setTimeout(function () { abrirLista(false); }, 150); });
    function cerrarLupa() { alero.classList.remove('vd-busca'); lupa.setAttribute('aria-expanded', 'false'); }
    lupa.addEventListener('click', function () {
        var si = alero.classList.toggle('vd-busca');
        lupa.setAttribute('aria-expanded', String(si));
        if (si) campo.focus();
    });
    document.addEventListener('click', function (e) {
        document.querySelectorAll('.vd-filtros[open]').forEach(function (f) { if (!f.contains(e.target)) f.open = false; });
    });

    /* ── Mostrador ────────────────────────────────────────────────────── */
    var mostrador = document.getElementById('vdMostrador'), aviso = document.getElementById('vdAviso');
    var badge = document.getElementById('kcCarritoBadge'), items = document.getElementById('kcDrawerItems'), puestas = '';
    function actualizarMostrador() {
        var n = badge.hidden ? 0 : Number(badge.textContent) || 0;
        mostrador.hidden = n === 0;
        raiz.classList.toggle('vd-con-mostrador', n > 0);
        document.getElementById('vdMostradorCuenta').textContent = n + (n === 1 ? ' producto' : ' productos');
        var filaTotal = document.getElementById('kcDrawerTotalRow');
        document.getElementById('vdMostradorTotal').textContent = document.getElementById(filaTotal.hidden ? 'kcDrawerSubtotal' : 'kcDrawerTotal').textContent;
        // Los últimos agregados quedan apoyados en el mostrador.
        var urls = Array.prototype.map.call(items.querySelectorAll('.kc-drawer-item-img img'), function (i) { return i.getAttribute('src'); }).slice(-4);
        if (urls.join() !== puestas) {
            puestas = urls.join();
            var caja = document.getElementById('vdMostradorFotos');
            caja.textContent = '';
            urls.forEach(function (u) { var i = document.createElement('img'); i.src = u; i.alt = ''; caja.appendChild(i); });
        }
        avisarUmbral();
    }
    // Cuánto falta para el próximo descuento por monto (mismo criterio que carrito.js).
    function avisarUmbral() {
        var datos = document.getElementById('kcDrawerSubtotal').dataset, logrado = 0, proximo = null;
        var escalas = (window.KC_OFERTAS_UMBRAL || []).map(function (o) {
            return { pct: parseFloat(o.porcentaje) || 0, falta: (parseFloat(o.monto_minimo) || 0) - Number(o.base_calculo === 'bruto' ? datos.lista : datos.monto) };
        });
        escalas.forEach(function (e) { if (e.falta <= 0) logrado = Math.max(logrado, e.pct); });
        escalas.forEach(function (e) { if (e.falta > 0 && e.pct > logrado && (!proximo || e.falta < proximo.falta)) proximo = e; });
        var texto = !proximo ? '' : 'Te faltan $' + Math.ceil(proximo.falta).toLocaleString('es-AR') + ' para el ' + proximo.pct.toLocaleString('es-AR') + '% menos';
        document.querySelectorAll('.vd-falta').forEach(function (el) {
            if (el.textContent === texto && el.hidden === !texto) return;   // está dentro de lo que se observa: sin esto se llama solo, sin fin
            el.textContent = texto;
            el.hidden = !texto;
        });
    }
    new MutationObserver(actualizarMostrador).observe(badge, { childList: true, attributes: true, characterData: true });
    new MutationObserver(actualizarMostrador).observe(document.getElementById('kcDrawerFootCarrito'), { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    document.getElementById('vdMostradorVer').addEventListener('click', function () { document.getElementById('kcBtnCarrito').click(); });
    document.addEventListener('click', function (e) {
        var b = e.target.closest('[data-carrito-agregar]');
        if (b) aviso.textContent = 'Agregado: ' + b.dataset.nombre + (b.dataset.varianteLabel ? ' (' + b.dataset.varianteLabel + ')' : '');
    });
})();
