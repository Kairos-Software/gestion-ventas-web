/* Plantilla Ronda: los platos, la mesa giratoria de la portada, la cinta de ofertas, las hojas que se abren y la bandeja del pedido. */
(function () {
    'use strict';

    var raiz = document.documentElement, viga = document.getElementById('rdViga');
    var quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* ── Platos ─────────────────────────────────────────────────────────
       Foto con fondo claro: se funde con el plato. Con fondo propio va
       recortada en redondo, adentro del plato. */
    var LADO = 60;
    function fondoClaro(img) {
        var c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
        c.width = c.height = LADO;
        x.fillStyle = '#fff';
        x.fillRect(0, 0, LADO, LADO);
        x.drawImage(img, 0, 0, LADO, LADO);
        var p = x.getImageData(0, 0, LADO, LADO).data, u = LADO - 1, claros = 0;
        function claro(i, j) {
            var k = (j * LADO + i) * 4, menor = Math.min(p[k], p[k + 1], p[k + 2]);
            return menor > 234 && Math.max(p[k], p[k + 1], p[k + 2]) - menor < 14;
        }
        for (var i = 0; i < LADO; i++) claros += claro(i, 0) + claro(i, u) + claro(0, i) + claro(u, i);
        // El producto puede tocar un borde: mandan las esquinas.
        return claro(0, 0) + claro(u, 0) + claro(0, u) + claro(u, u) > 2 && claros / LADO / 4 > 0.35;
    }
    document.querySelectorAll('[data-plato] img, [data-puesto] img').forEach(function (img) {
        function lista() {
            try { if (!fondoClaro(img)) img.closest('[data-plato], [data-puesto]').classList.add('rd-con-fondo'); } catch (e) { /* foto de otro dominio */ }
        }
        if (img.complete && img.naturalWidth) lista();
        else img.addEventListener('load', lista, { once: true });
    });

    /* ── La mesa giratoria ──────────────────────────────────────────────
       Anda sin 3D: el plato se ve desde arriba y las flechas cambian el producto.
       El 3D se carga después; al bajar, la cámara sube hasta mirar la mesa desde
       arriba, con todos los productos alrededor. */
    (function () {
        var portada = document.querySelector('.rd-portada');
        if (!portada) return;
        var fijo = portada.firstElementChild, mesa = portada.querySelector('.rd-mesa'), titular = portada.querySelector('.rd-titular'), cartel = portada.querySelector('.rd-cartel'), centro = portada.querySelector('.rd-centro');
        var puestos = Array.prototype.map.call(portada.querySelectorAll('[data-puesto]'), function (el) { return { el: el, foto: el.querySelector('img') }; });
        var carteles = portada.querySelectorAll('[data-cartel]'), pausa = document.getElementById('rdPausa'), borde = portada.querySelector('.rd-borde');
        var n = puestos.length, actual = 0, escena = null, lento = mesa.dataset.giro === 'lento', fijada = mesa.dataset.giro === 'quieto';      // lo elige el negocio en el panel
        var giro = 0, meta = 0, alto = 0, metaAlto = 0, alba = 1, inicio = 0, lado = 0, puntero = 0, pedida = false, antes = 0, lentos = 0, agarre = null, vueltas = 0, reloj = 0;
        var fija = false, medida = false;       // sin placa de video o sin animaciones: la mesa se dibuja una vez por producto, sin movimiento

        function mostrar(i) {
            actual = (i % n + n) % n;
            carteles.forEach(function (c, k) { c.hidden = k !== actual; });
            if (!escena) puestos.forEach(function (p, k) { p.el.hidden = k !== actual; });
        }
        // Al girar hacia un producto, el camino más corto (con dos productos hay un lugar vacío en la mesa)
        function girarA(i) {
            var L = escena ? escena.lugares : n, d = ((i - meta) % L + L) % L;
            if (d > L / 2) d -= L;
            meta = Math.round(meta + d);
            mostrar(i);
            borde.style.transform = 'rotate(' + -meta * 360 / L + 'deg)';
            pedir();
        }
        function pasar(d) { girarA(((actual + d) % n + n) % n); }

        function pedir() { if (!pedida && escena) { pedida = true; requestAnimationFrame(cuadro); } }
        function cuadro(t) {
            pedida = false;
            if (!escena) return;
            var cuanto = antes ? t - antes : 16, dt = Math.min(0.05, cuanto / 1000), sigue = false;
            if (fija) { giro = meta; lado = puntero = 0; }
            if (Math.abs(meta - giro) > 0.0006) { if (!agarre) giro += (meta - giro) * (1 - Math.exp(-dt * (lento && reloj ? 1.8 : 4.2))); sigue = true; } else giro = meta;
            if (Math.abs(metaAlto - alto) > 0.0006) { alto += (metaAlto - alto) * (1 - Math.exp(-dt * 9)); sigue = true; } else alto = metaAlto;
            if (Math.abs(puntero - lado) > 0.004) { lado += (puntero - lado) * (1 - Math.exp(-dt * 3)); sigue = true; }
            if (alba < 1) { inicio = inicio || t; alba = Math.min(1, (t - inicio) / 2300); sigue = true; }
            if (portada.getBoundingClientRect().bottom > 0) {
                if (antes && alba === 1 && !fija) {       // equipo lento: menos detalle y, si no alcanza, queda el plato sin 3D
                    lentos = cuanto > 42 ? lentos + 1 : Math.max(0, lentos - 0.5);
                    if (lentos > 14) { lentos = 0; if (!escena.aliviar()) aquietar(); }
                }
                // La entrada: el plato llega girando y frena. Y al subir la cámara, da un cuarto de vuelta.
                escena.dibujar(giro - Math.pow(1 - alba, 3) * 1.6 + alto * escena.lugares * 0.16, alto, alba, lado);
                if (fija && !medida) { medida = true; if (escena.esperar() > 3000) { apagar(); return; } }      // ni una quieta: el plato plano
                acomodar();
            }
            antes = sigue ? t : 0;
            if (sigue) pedir();
        }
        function acomodar() {
            puestos.forEach(function (p, i) {
                var r = escena.lugar(i), e = p.el.style;
                e.transform = 'translate(' + r.x.toFixed(1) + 'px,' + r.y.toFixed(1) + 'px)';
                e.width = r.w.toFixed(1) + 'px';
                e.height = r.h.toFixed(1) + 'px';
                e.zIndex = Math.round(10 + r.frente * 10);
            });
            fijo.style.setProperty('--alto', alto.toFixed(3));
            fijo.classList.toggle('rd-desde-arriba', alto > 0.55);
        }
        function medir() {
            if (!escena) return;
            var f = fijo.getBoundingClientRect(), m = mesa.getBoundingClientRect();
            escena.encuadrar({ x: m.left - f.left, y: m.top - f.top, w: m.width, h: m.height });
            fijo.style.setProperty('--radio-centro', escena.radioArriba().toFixed(0) + 'px');
            subir();
            pedir();
        }
        function subir() {
            var largo = portada.offsetHeight - fijo.offsetHeight;
            metaAlto = largo > 40 ? Math.max(0, Math.min(1, (window.scrollY - portada.offsetTop) / largo * 1.12 - 0.04)) : 0;
        }
        function aquietar() {
            fija = true;
            raiz.classList.remove('rd-sube');
            fijo.classList.add('rd-fija');
            alba = 1;
            subir();
            alto = metaAlto;
            parar();
        }
        function apagar() {
            if (escena) escena.soltar();
            escena = null;
            raiz.classList.remove('rd-tres', 'rd-sube', 'rd-luz');
            fijo.style.removeProperty('--alto');
            puestos.forEach(function (p) { p.el.removeAttribute('style'); });
            parar();
            if (n) mostrar(actual);
        }
        function script(url) {
            return new Promise(function (bien, mal) { var s = document.createElement('script'); s.src = url; s.onload = bien; s.onerror = mal; document.head.appendChild(s); });
        }
        function encender() {
            puestos.forEach(function (p) { p.foto.loading = 'eager'; });
            Promise.all([script(portada.dataset.tres).then(function () { return script(portada.dataset.escena); }), script(portada.dataset.recorte), document.fonts.load('500 40px Unbounded')].concat(puestos.map(function (p) {
                return p.foto.decode().catch(function () { p.el.remove(); p.foto = null; });
            }))).then(function () {
                if (puestos.some(function (p) { return !p.foto; })) throw new Error('foto');
                escena = window.RondaEscena(fijo, puestos, mesa.dataset.borde, mesa.dataset.material);
                fijo.insertBefore(escena.lienzo, titular);
                escena.lienzo.addEventListener('webglcontextlost', apagar);
                raiz.classList.add('rd-luz');
                puestos.forEach(function (p) { p.el.hidden = false; });
                alba = window.scrollY > 80 ? 1 : 0;
                if (quieto || escena.quieta) aquietar();
                medir();
                alto = metaAlto;
                if (!fija) arrancar();
            }).catch(apagar);      // sin 3D (o foto de otro dominio): queda el plato visto desde arriba
        }

        /* Gira sola hasta completar una vuelta; para con el primer gesto o con el botón */
        function arrancar() {
            if (n < 2 || !pausa || fijada) return;
            pausa.hidden = false;
            vueltas = 0;
            clearInterval(reloj);
            reloj = setInterval(function () {
                if (document.hidden || alto > 0.1 || fijo.matches(':hover, :focus-within') && !pausa.matches(':focus')) return;
                pasar(1);
                if (++vueltas >= n) parar();
            }, lento ? 8000 : 4600);
            rotular();
        }
        function parar() { clearInterval(reloj); reloj = 0; rotular(); }
        function rotular() {
            if (!pausa) return;
            pausa.classList.toggle('rd-parado', !reloj);
            pausa.setAttribute('aria-label', reloj ? 'Detener el giro' : 'Que gire sola');
            if (!escena || fija) pausa.hidden = true;
        }
        if (pausa) pausa.addEventListener('click', function () { if (reloj) parar(); else { arrancar(); pasar(1); } });
        portada.querySelectorAll('[data-girar]').forEach(function (b) { b.addEventListener('click', function () { parar(); pasar(Number(b.dataset.girar)); }); });

        /* Con el dedo o el mouse: se agarra la mesa y se la hace girar */
        fijo.addEventListener('pointerdown', function (e) {
            if (!escena || fija || n < 2 || alto > 0.3 || e.button || e.target.closest('.rd-cartel, .rd-titular')) return;
            agarre = { x: e.clientX, y: e.clientY, giro: giro, movio: false, v: 0, t: e.timeStamp, id: e.pointerId };
        });
        window.addEventListener('pointermove', function (e) {
            if (e.pointerType === 'mouse' && escena) { puntero = e.clientX / window.innerWidth * 2 - 1; if (alto < 1) pedir(); }
            if (!agarre || e.pointerId !== agarre.id) return;
            var d = e.clientX - agarre.x;
            if (!agarre.movio) {
                if (Math.abs(d) < 8) return;
                agarre.movio = true;
                parar();
                fijo.classList.add('rd-agarrada');
            }
            var nuevo = agarre.giro - d / escena.radio() * escena.lugares / (Math.PI * 2) * 1.5;
            agarre.v = (nuevo - giro) / Math.max(1, e.timeStamp - agarre.t);
            agarre.t = e.timeStamp;
            giro = nuevo;
            meta = giro + 0.001;
            pedir();
        }, { passive: true });
        function soltar(e) {
            if (!agarre || e.pointerId !== agarre.id) return;
            var a = agarre;
            agarre = null;
            fijo.classList.remove('rd-agarrada');
            if (!a.movio) return;
            var L = escena.lugares, destino = Math.round(giro + a.v * 260);
            while (((destino % L) + L) % L >= n) destino += a.v < 0 ? -1 : 1;       // el lugar vacío se saltea
            meta = destino;
            mostrar(((destino % L) + L) % L);
            pedir();
            window.addEventListener('click', frenar, { capture: true, once: true });
            setTimeout(function () { window.removeEventListener('click', frenar, true); }, 50);
        }
        function frenar(e) { e.preventDefault(); e.stopPropagation(); }              // arrastrar no es tocar un producto
        window.addEventListener('pointerup', soltar);
        window.addEventListener('pointercancel', soltar);
        puestos.forEach(function (p, i) {
            p.el.addEventListener('click', function (e) {
                if (!escena || i === actual || alto > 0.55) return;                  // el de adelante, o mirando desde arriba: a su página
                e.preventDefault();
                parar();
                girarA(i);
            });
            // Con teclado o control remoto, la mesa trae adelante el producto en foco
            p.el.addEventListener('focus', function () { if (escena && i !== actual && p.el.matches(':focus-visible')) { parar(); girarA(i); } });
        });

        if (raiz.classList.contains('rd-tres')) {
            window.addEventListener('scroll', function () { if (escena) { subir(); if (Math.abs(metaAlto - alto) > 0.0006) pedir(); } }, { passive: true });
            var demora;
            new ResizeObserver(function () { clearTimeout(demora); demora = setTimeout(medir, 120); }).observe(mesa);
            window.addEventListener('catalogo:tonos', function () { if (escena) { escena.pintar(); pedir(); } });
            if (document.readyState === 'complete') encender(); else window.addEventListener('load', encender);
        }
    })();

    var menu = document.getElementById('rdMenu');
    function abrirMenu(si) { viga.classList.toggle('rd-abre', si); menu.setAttribute('aria-expanded', String(si)); }
    menu.addEventListener('click', function () { abrirMenu(!viga.classList.contains('rd-abre')); });
    document.addEventListener('click', function (e) { if (!viga.contains(e.target) || e.target.closest('.rd-enlaces a')) abrirMenu(false); });
    viga.addEventListener('keydown', function (e) { if (e.key === 'Escape' && viga.classList.contains('rd-abre')) { abrirMenu(false); menu.focus(); } });

    /* ── Las categorías acompañan la curva de la mesa ───────────────────── */
    document.querySelectorAll('[data-platitos]').forEach(function (caja) {
        var tira = caja.querySelector('ul'), platos = tira.children, pedido = false;
        function curvar() {
            pedido = false;
            var W = window.innerWidth, R = W * 1.35, t = tira.getBoundingClientRect();          // el mismo radio que .rd-orilla
            Array.prototype.map.call(platos, function (li) { return t.left + li.offsetLeft - tira.scrollLeft + li.offsetWidth / 2 - W / 2; }).forEach(function (d, i) {
                platos[i].style.setProperty('--baja', (Math.sqrt(Math.max(0, R * R - d * d)) - R).toFixed(1));
            });
        }
        function pedir() { if (!pedido) { pedido = true; requestAnimationFrame(curvar); } }
        tira.style.position = 'relative';
        tira.addEventListener('scroll', pedir, { passive: true });
        window.addEventListener('resize', pedir);
        var activa = tira.querySelector('[aria-current]');
        if (activa) tira.scrollLeft = activa.parentNode.offsetLeft + activa.offsetWidth / 2 - tira.clientWidth / 2;
        curvar();
    });

    /* ── La cinta de ofertas y las fotos del negocio ────────────────────
       Con pausa, la cinta avanza sola, despacio, y al llegar al final vuelve. Se frena mientras se la
       mira de cerca (mouse, dedo o teclado), fuera de la pantalla y si se pidió menos movimiento. */
    document.querySelectorAll('[data-cinta]').forEach(function (caja) {
        var pista = caja.querySelector('[data-pista]'), botones = caja.querySelectorAll('[data-mover]'), mandos = caja.querySelector('.rd-mandos'), pausa = caja.querySelector('[data-pausa]');
        var anda = Boolean(pausa) && !quieto, aVista = false, hasta = 0, sentido = 1, lugar = 0, antes = 0, corriendo = false;
        function sobra() { return pista.scrollWidth - pista.clientWidth; }
        function estado() {
            mandos.hidden = sobra() < 9;
            if (pausa) pausa.hidden = quieto;
            botones.forEach(function (b) { b.disabled = Number(b.dataset.mover) < 0 ? pista.scrollLeft < 8 : pista.scrollLeft > sobra() - 8; });
        }
        function esperar(ms) { hasta = performance.now() + ms; }
        function andar(t) {
            if (!anda || !aVista || sobra() < 9) { corriendo = false; return; }
            requestAnimationFrame(andar);
            var dt = Math.min(50, t - antes);
            antes = t;
            if (t < hasta || document.hidden || pista.matches(':hover, :focus-within')) { lugar = pista.scrollLeft; return; }
            lugar += sentido * dt * 0.028;
            if (lugar >= sobra() || lugar <= 0) { sentido = lugar <= 0 ? 1 : -1; lugar = Math.max(0, Math.min(sobra(), lugar)); esperar(1400); }
            pista.scrollLeft = lugar;
        }
        function arrancar() { if (anda && aVista && !corriendo) { corriendo = true; lugar = pista.scrollLeft; antes = performance.now(); requestAnimationFrame(andar); } }
        if (pausa) {
            new IntersectionObserver(function (e) { aVista = e[e.length - 1].isIntersecting; arrancar(); }).observe(pista);
            pausa.addEventListener('click', function () {
                anda = !anda;
                pausa.classList.toggle('rd-parado', !anda);
                pausa.setAttribute('aria-label', anda ? 'Detener la cinta' : 'Que avance sola');
                arrancar();
            });
            ['pointerdown', 'wheel', 'touchmove'].forEach(function (g) { pista.addEventListener(g, function () { esperar(4000); }, { passive: true }); });
        }
        botones.forEach(function (b) {
            b.addEventListener('click', function () {
                var paso = pista.children[0].getBoundingClientRect().width;
                esperar(5000);
                pista.scrollBy({ left: Number(b.dataset.mover) * paso * Math.max(1, Math.floor(pista.clientWidth / paso) - 1), behavior: quieto ? 'auto' : 'smooth' });
            });
        });
        pista.addEventListener('focusin', function (e) {      // con el teclado o el control remoto, la pieza enfocada queda entera a la vista
            var pieza = Array.prototype.find.call(pista.children, function (x) { return x.contains(e.target); });
            if (pieza && e.target.matches(':focus-visible')) pieza.scrollIntoView({ block: 'nearest', inline: 'center', behavior: quieto ? 'auto' : 'smooth' });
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

    /* ── Hojas que se abren: buscar y filtrar ─────────────────────────── */
    document.addEventListener('click', function (e) {
        var abre = e.target.closest('[data-hoja]'), hoja = e.target.closest('.rd-hoja');
        if (abre) {
            hoja = document.getElementById(abre.dataset.hoja);
            hoja.showModal();
            if (hoja.contains(campo)) campo.focus();
        }
        else if (hoja && (e.target === hoja || e.target.closest('[data-cerrar]'))) hoja.close();      // tocar afuera también cierra
    });

    /* ── Buscador ─────────────────────────────────────────────────────── */
    var form = document.getElementById('rdBuscar'), campo = document.getElementById('rdBuscarCampo'), lista = document.getElementById('rdSugerencias');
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
            a.id = 'rdSug' + i;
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

    /* ── La bandeja: cuánto lleva el pedido ───────────────────────────── */
    var aviso = document.getElementById('rdAviso'), total = document.getElementById('rdTotal');
    var badge = document.getElementById('kcCarritoBadge'), contado = null, callar = 0;
    function actualizarResumen() {
        var hay = !badge.hidden && Number(badge.textContent) > 0, filaTotal = document.getElementById('kcDrawerTotalRow');
        raiz.classList.toggle('rd-con-pedido', hay);
        total.hidden = !hay;
        total.textContent = document.getElementById(filaTotal.hidden ? 'kcDrawerSubtotal' : 'kcDrawerTotal').textContent;
        avisarUmbral();
        // Sobre la bandeja, lo que falta se cuenta sólo al cambiar el pedido y un rato: si no, taparía la página
        if (total.textContent !== contado && contado !== null && hay) {
            raiz.classList.add('rd-cuenta-falta');
            clearTimeout(callar);
            callar = setTimeout(function () { raiz.classList.remove('rd-cuenta-falta'); }, 6000);
        }
        contado = total.textContent;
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
        document.querySelectorAll('.rd-falta').forEach(function (el) {
            if (el.textContent === texto && el.hidden === !texto) return;   // está dentro de lo que se observa: sin esto se llama solo, sin fin
            el.textContent = texto;
            el.hidden = !texto;
        });
    }
    new MutationObserver(actualizarResumen).observe(badge, { childList: true, attributes: true, characterData: true });
    new MutationObserver(actualizarResumen).observe(document.getElementById('kcDrawerFootCarrito'), { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    document.addEventListener('click', function (e) {
        var b = e.target.closest('[data-carrito-agregar]');
        if (b) aviso.textContent = 'Agregado: ' + b.dataset.nombre + (b.dataset.varianteLabel ? ' (' + b.dataset.varianteLabel + ')' : '');
    });
})();
