/* Plantilla Atrio: los nichos, la portada, la luz que avanza al bajar, el buscador y el resumen del pedido. */
(function () {
    'use strict';

    var raiz = document.documentElement, viga = document.getElementById('atViga');
    var quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* ── Nichos ─────────────────────────────────────────────────────────
       Foto con fondo claro: se funde con el nicho. Con fondo propio, lo llena. */
    var LADO = 80;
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
    document.querySelectorAll('[data-nicho] img, .at-vano img').forEach(function (img) {
        function lista() {
            try {
                if (mirar(img)) return;
                img.classList.add('at-foto');
                if (img.parentNode.classList.contains('at-nicho')) img.parentNode.classList.add('at-nicho--foto');
            } catch (e) { /* foto de otro dominio */ }
        }
        if (img.complete && img.naturalWidth) lista();
        else img.addEventListener('load', lista, { once: true });
    });

    /* ── El sol ───────────────────────────────────────────────────────────
       Entra del lado que eligió el negocio (data-hora: 0 a la mañana, 100 a la
       tarde) y avanza un poco al bajar. */
    var pedido = false, hora = (Number(raiz.dataset.hora) || 12) / 100;
    function sol() {
        pedido = false;
        var t = hora * 0.65 + 0.35 * Math.max(0, Math.min(1, window.scrollY / Math.max(1, raiz.scrollHeight - window.innerHeight)));
        raiz.style.setProperty('--sx', (1.1 - 0.75 * t).toFixed(3));
        raiz.style.setProperty('--sy', (0.5 + 0.7 * t).toFixed(3));
    }
    sol();
    if (!quieto) window.addEventListener('scroll', function () { if (!pedido) { pedido = true; requestAnimationFrame(sol); } }, { passive: true });

    // Con un nombre y enlaces muy largos la viga crece: lo que se mide contra ella tiene que saberlo
    new ResizeObserver(function () {
        if (!viga.matches('.at-abre, .at-busca')) document.body.style.setProperty('--viga', viga.offsetHeight + 'px');
    }).observe(viga);

    /* ── La portada ─────────────────────────────────────────────────────
       Un carrusel común: las flechas, los puntos, el dedo o el teclado llevan de
       un espacio al otro y, si el negocio quiere, pasa solo. La cámara camina de
       costado por el muro. Anda solo con CSS; el muro en 3D se carga después y
       se pone por detrás. */
    (function () {
        var rec = document.querySelector('.at-recorrido');
        if (!rec || !raiz.classList.contains('at-camina')) return;
        var fijo = rec.firstElementChild, puntos = rec.querySelectorAll('[data-ir]'), pausa = rec.querySelector('[data-pausa]'), numero = rec.querySelector('[data-numero]');
        var tramos = Array.prototype.map.call(rec.querySelectorAll('[data-espacio]'), function (el) {
            return { el: el, foto: el.querySelector('.at-vano img'), vano: el.querySelector('.at-vano'), placa: el.querySelector('.at-placa') };
        });
        var ultimo = tramos.length - 1, cam = 0, meta = 0, pedida = false, antes = 0, paso = 0, escena = null, alba = 1, inicio = 0, lado = 0, puntero = 0, lentos = 0;
        var fija = false, pintada = false;      // sin placa de video: la escena se dibuja una vez por espacio, sin movimiento
        var cabe = window.matchMedia('(min-height: 34em)');    // la misma altura que pide base.html
        var enmarcada = raiz.classList.contains('at-enmarcada');
        var CADA = 7000, reloj = null, parado = !rec.hasAttribute('data-pasa') || quieto || !ultimo, encima = false, adentro = false, aLaVista = true;

        function activo() { return enmarcada || cabe.matches; }
        function ir(i) {
            meta = Math.max(0, Math.min(ultimo, i));
            puntos.forEach(function (b, j) { if (j === meta) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
            if (numero) numero.textContent = meta + 1;
            if (quieto || fija) cam = meta;
            pedir();
            programar();
        }
        // Pasa solo mientras nadie lo está mirando de cerca: con el mouse encima, el foco adentro
        // o la portada fuera de la pantalla, espera.
        function programar() {
            clearTimeout(reloj);
            if (parado || encima || adentro || !aLaVista || document.hidden) return;
            reloj = setTimeout(function () { ir(meta >= ultimo ? 0 : meta + 1); }, CADA);
        }
        function acomodar() {
            var W = fijo.clientWidth, k = escena ? escena.factorTabique : 1;
            tramos.forEach(function (t, i) {
                var x = (i - cam) * paso;
                t.el.style.transform = 'translate3d(' + x.toFixed(2) + 'px,0,0)';
                // El que no está a la vista no se puede tocar ni enfocar con el dedo
                t.el.toggleAttribute('inert', Math.abs(i - meta) > 0.5 && Math.abs(i - cam) > 0.5);
                if (!escena) return;
                // Lo que está delante del muro se corre más rápido que el muro
                if (t.vano && !t.el.classList.contains('at-espacio--lamina')) t.vano.style.transform = 'translate3d(' + (x * (escena.factorFoto - 1)).toFixed(2) + 'px,0,0)';
                if (t.placa && !t.el.classList.contains('at-espacio--lamina')) t.placa.style.transform = 'translate3d(' + (x * (escena.factorPlaca - 1) + (t.corre ? t.corre[0] : 0)).toFixed(2) + 'px,' + (t.corre ? t.corre[1] : 0).toFixed(1) + 'px,0)';
                // Los tabiques tapan el texto que les queda atrás
                var izq = (i - 0.5 - cam) * paso, der = (i + 0.5 - cam) * paso;
                izq = W / 2 + izq * (izq > 0 ? k : 1);
                der = W / 2 + der * (der < 0 ? k : 1);
                var a = Math.max(0, izq - x), b = Math.max(0, W + x - der);
                t.el.style.clipPath = Math.abs(i - cam) < 0.003 ? 'none' : 'inset(0 ' + b.toFixed(1) + 'px 0 ' + a.toFixed(1) + 'px)';
            });
        }
        function pedir() { if (!pedida && activo()) { pedida = true; requestAnimationFrame(cuadro); } }
        function cuadro(t) {
            pedida = false;
            if (!activo()) return;
            var cuanto = antes ? t - antes : 16, dt = Math.min(0.05, cuanto / 1000), sigue = false;
            if (Math.abs(meta - cam) > 0.0004) { cam += (meta - cam) * (1 - Math.exp(-dt * 6)); sigue = true; } else cam = meta;
            if (Math.abs(puntero - lado) > 0.004) { lado += (puntero - lado) * (1 - Math.exp(-dt * 3)); sigue = true; }
            acomodar();
            if (escena && rec.getBoundingClientRect().bottom > 0) {
                if (alba < 1) {
                    inicio = inicio || t;
                    var q = Math.min(1, (t - inicio) / 2200);
                    alba = 1 - Math.pow(1 - q, 3);
                    sigue = true;
                }
                if (escena.hornear(fija ? 14 : 5)) {
                    sigue = true;
                    if (fija && pintada) { antes = t; pedir(); return; }
                } else if (antes && !fija) {       // equipo lento: menos detalle y, si no alcanza, queda el muro de CSS
                    lentos = cuanto > 42 ? lentos + 1 : Math.max(0, lentos - 0.5);
                    if (lentos > 14) { lentos = 0; if (!escena.aliviar()) { fija = true; cam = meta; lado = puntero = 0; acomodar(); } }
                }
                // El sol avanza un poco de un espacio al otro, alrededor de la hora elegida
                escena.dibujar(cam, Math.max(0, Math.min(1, hora + (ultimo ? cam / ultimo - 0.5 : 0) * 0.2)), alba, lado);
                if (fija && !pintada && escena.esperar() > 3000) { apagar(); pedir(); return; }       // ni una quieta: quedan los muros de CSS
                pintada = true;
            }
            antes = sigue ? t : 0;
            if (sigue) pedir();
        }
        function medir() {
            if (!activo()) return;
            paso = fijo.clientWidth * 0.94;
            pintada = false;
            if (escena) escena.construir(paso);
            pedir();
        }
        function apagar() {
            escena.soltar();
            escena = null;
            rec.classList.remove('at-luz');
            limpiar();
        }
        function limpiar() {
            tramos.forEach(function (t) { t.el.style.clipPath = ''; t.el.removeAttribute('inert'); [t.el, t.vano, t.placa].forEach(function (e) { if (e) e.style.transform = ''; }); });
        }
        // Teléfono acostado: no hay alto para el carrusel, los espacios se apilan. Al pararlo, vuelve.
        if (!enmarcada) cabe.addEventListener('change', function () {
            raiz.classList.toggle('at-camina', cabe.matches);
            rec.classList.toggle('at-luz', cabe.matches && !!escena);
            if (cabe.matches) { medir(); programar(); } else { limpiar(); clearTimeout(reloj); }
        });
        function script(url) {
            return new Promise(function (bien, mal) { var s = document.createElement('script'); s.src = url; s.onload = bien; s.onerror = mal; document.head.appendChild(s); });
        }
        function encender() {
            if (!rec.dataset.tres) return;          // el negocio apagó el 3D: quedan los muros de CSS
            tramos.forEach(function (t) { if (t.foto) t.foto.loading = 'eager'; });
            Promise.all([script(rec.dataset.tres).then(function () { return script(rec.dataset.escena); }), script(rec.dataset.recorte), document.fonts.ready].concat(tramos.map(function (t) {
                return t.foto && t.foto.decode().catch(function () { t.foto = null; });
            }))).then(function () {
                escena = window.AtrioEscena(fijo, tramos);
                fijo.insertBefore(escena.lienzo, fijo.firstChild);
                escena.lienzo.addEventListener('webglcontextlost', function () { if (escena) apagar(); });
                rec.classList.toggle('at-luz', activo());
                fija = escena.quieta;
                alba = quieto || fija || window.scrollY > 80 ? 1 : 0;
                medir();
            }).catch(function () { if (escena) apagar(); });      // sin 3D (o foto de otro dominio): queda el muro de CSS
        }

        medir();
        fijo.addEventListener('scroll', function () { fijo.scrollLeft = 0; });        // el foco no corre el muro de costado
        var ancho = fijo.clientWidth, alto = fijo.clientHeight, demora;
        new ResizeObserver(function () {
            if (fijo.clientWidth === ancho && fijo.clientHeight === alto) return;
            ancho = fijo.clientWidth;
            alto = fijo.clientHeight;
            clearTimeout(demora);
            demora = setTimeout(medir, 120);
        }).observe(fijo);
        window.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' && escena && !fija) { puntero = e.clientX / window.innerWidth * 2 - 1; if (rec.getBoundingClientRect().bottom > 0) pedir(); } }, { passive: true });

        // Los controles
        puntos.forEach(function (b) { b.addEventListener('click', function () { ir(Number(b.dataset.ir)); }); });
        rec.querySelectorAll('[data-paso]').forEach(function (b) {
            b.addEventListener('click', function () { var i = meta + Number(b.dataset.paso); ir(i < 0 ? ultimo : i > ultimo ? 0 : i); });
        });
        if (pausa) {
            pausa.hidden = parado;
            pausa.addEventListener('click', function () {
                parado = !parado;
                pausa.setAttribute('aria-pressed', String(parado));
                pausa.setAttribute('aria-label', parado ? 'Seguir pasando la portada' : 'Pausar la portada');
                programar();
            });
        }
        rec.addEventListener('keydown', function (e) {
            if (e.target.matches('input, textarea, select') || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
            e.preventDefault();
            var i = meta + (e.key === 'ArrowLeft' ? -1 : 1);
            ir(i < 0 ? ultimo : i > ultimo ? 0 : i);
        });
        // Con el dedo: deslizar de costado pasa de espacio; para arriba o abajo, la página baja como siempre.
        var toque = null;
        fijo.addEventListener('pointerdown', function (e) { if (e.pointerType !== 'mouse') toque = { x: e.clientX, y: e.clientY }; });
        fijo.addEventListener('pointerup', function (e) {
            if (!toque) return;
            var dx = e.clientX - toque.x, dy = e.clientY - toque.y;
            toque = null;
            if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) ir(meta + (dx < 0 ? 1 : -1));
        });
        fijo.addEventListener('pointercancel', function () { toque = null; });
        // Con teclado o control remoto, el carrusel va hasta el espacio en foco
        tramos.forEach(function (t, i) { t.el.addEventListener('focusin', function () { if (activo() && meta !== i) ir(i); }); });
        // Cuándo esperar
        fijo.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') { encima = true; programar(); } });
        fijo.addEventListener('pointerleave', function () { encima = false; programar(); });
        rec.addEventListener('focusin', function () { adentro = true; programar(); });
        rec.addEventListener('focusout', function (e) { if (!rec.contains(e.relatedTarget)) { adentro = false; programar(); } });
        document.addEventListener('visibilitychange', programar);
        new IntersectionObserver(function (q) { aLaVista = q[0].isIntersecting; programar(); }, { threshold: 0.35 }).observe(rec);
        window.addEventListener('catalogo:tonos', medir);
        if (document.readyState === 'complete') encender(); else window.addEventListener('load', encender);
    })();

    var menu = document.getElementById('atMenu');
    menu.addEventListener('click', function () { menu.setAttribute('aria-expanded', String(viga.classList.toggle('at-abre'))); });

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
    var form = document.getElementById('atBuscar'), campo = document.getElementById('atBuscarCampo');
    var lista = document.getElementById('atSugerencias'), lupa = document.getElementById('atLupa');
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
            a.id = 'atSug' + i;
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
        if (e.key === 'Escape') { abrirLista(false); if (viga.classList.contains('at-busca')) { cerrarLupa(); lupa.focus(); } return; }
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
    function cerrarLupa() { viga.classList.remove('at-busca'); lupa.setAttribute('aria-expanded', 'false'); }
    lupa.addEventListener('click', function () {
        var si = viga.classList.toggle('at-busca');
        lupa.setAttribute('aria-expanded', String(si));
        if (si) campo.focus();
    });
    document.addEventListener('click', function (e) {
        document.querySelectorAll('.at-filtros[open]').forEach(function (f) { if (!f.contains(e.target)) f.open = false; });
    });

    /* ── Resumen ────────────────────────────────────────────────────── */
    var resumen = document.getElementById('atResumen'), aviso = document.getElementById('atAviso');
    var badge = document.getElementById('kcCarritoBadge');
    function actualizarResumen() {
        var n = badge.hidden ? 0 : Number(badge.textContent) || 0;
        resumen.hidden = n === 0;
        raiz.classList.toggle('at-con-resumen', n > 0);
        document.getElementById('atResumenCuenta').textContent = n + (n === 1 ? ' producto' : ' productos');
        var filaTotal = document.getElementById('kcDrawerTotalRow');
        document.getElementById('atResumenTotal').textContent = document.getElementById(filaTotal.hidden ? 'kcDrawerSubtotal' : 'kcDrawerTotal').textContent;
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
        document.querySelectorAll('.at-falta').forEach(function (el) {
            if (el.textContent === texto && el.hidden === !texto) return;   // está dentro de lo que se observa: sin esto se llama solo, sin fin
            el.textContent = texto;
            el.hidden = !texto;
        });
    }
    new MutationObserver(actualizarResumen).observe(badge, { childList: true, attributes: true, characterData: true });
    new MutationObserver(actualizarResumen).observe(document.getElementById('kcDrawerFootCarrito'), { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    document.getElementById('atResumenVer').addEventListener('click', function () { document.getElementById('kcBtnCarrito').click(); });
    document.addEventListener('click', function (e) {
        var b = e.target.closest('[data-carrito-agregar]');
        if (b) aviso.textContent = 'Agregado: ' + b.dataset.nombre + (b.dataset.varianteLabel ? ' (' + b.dataset.varianteLabel + ')' : '');
    });
})();
