/* Plantilla Estuche: la tapa que se abre, los productos recortados en sus huecos,
   el menú, el buscador, los carruseles y el resumen del pedido. El estuche es CSS:
   si algo de esto falla, la tapa se abre sola a los pocos segundos (lumina.css). */
(function () {
    'use strict';

    var raiz = document.documentElement;
    var quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* ── El estuche ───────────────────────────────────────────────────── */
    (function () {
        var escena = document.querySelector('.es-escena'), estuche = document.getElementById('esEstuche');
        if (!escena || !estuche) return;
        var fotos = Array.prototype.slice.call(estuche.querySelectorAll('.es-producto'));
        function abrir() { setTimeout(function () { estuche.classList.add('es-abierto'); }, quieto ? 0 : 350); }
        function listas() { fotos.forEach(function (f) { f.classList.add('es-listo'); }); abrir(); }
        function cargada(img) {
            return img.complete && img.naturalWidth ? Promise.resolve() : new Promise(function (bien) { img.addEventListener('load', bien, { once: true }); img.addEventListener('error', bien, { once: true }); });
        }
        // Una foto sobre fondo blanco queda recortada, apoyada en el forro; una con fondo propio cubre el hueco.
        function recortar(img) {
            return cargada(img).then(function () {
                var r = null;
                try { if (img.naturalWidth) r = window.recortarProducto(img); } catch (e) { r = null; }      // foto de otro dominio: queda entera
                if (!r) { img.classList.add('es-lleno'); return; }
                var m = r.m, c = document.createElement('canvas');
                c.width = m.der - m.izq;
                c.height = m.inf - m.sup;
                c.getContext('2d').drawImage(r.lienzo, m.izq, m.sup, c.width, c.height, 0, 0, c.width, c.height);
                return new Promise(function (bien) {
                    c.toBlob(function (b) {
                        if (!b) { bien(); return; }
                        img.addEventListener('load', bien, { once: true });
                        img.addEventListener('error', bien, { once: true });
                        img.classList.add('es-recortado');
                        img.dataset.foto = img.src;         // la original: el editor la muestra en su estuche
                        img.src = URL.createObjectURL(b);
                    });
                });
            });
        }
        if (!fotos.length) { abrir(); return; }
        var s = document.createElement('script');
        s.src = escena.dataset.recorte;
        s.onload = function () {
            var todo = Promise.all(fotos.map(function (f) { return recortar(f).catch(function () {}); }));
            Promise.race([todo, new Promise(function (r) { setTimeout(r, 2500); })]).then(listas);
        };
        s.onerror = listas;
        document.head.appendChild(s);

        // Con el mouse, el estuche gira apenas sobre la mesa
        if (quieto) return;
        var gira = 0, inclina = 0, metaG = 0, metaI = 0, pedida = false, aLaVista = true;
        function cuadro() {
            pedida = false;
            gira += (metaG - gira) * 0.08;
            inclina += (metaI - inclina) * 0.08;
            estuche.style.setProperty('--gira', gira.toFixed(3) + 'deg');
            estuche.style.setProperty('--inclina', inclina.toFixed(3) + 'deg');
            if (Math.abs(metaG - gira) > 0.01 || Math.abs(metaI - inclina) > 0.01) pedir();
        }
        function pedir() { if (!pedida) { pedida = true; requestAnimationFrame(cuadro); } }
        new IntersectionObserver(function (q) { aLaVista = q[0].isIntersecting; }).observe(escena);
        window.addEventListener('pointermove', function (e) {
            if (e.pointerType !== 'mouse' || !aLaVista) return;
            metaG = (e.clientX / window.innerWidth - 0.5) * -7;
            metaI = (e.clientY / window.innerHeight - 0.5) * 5;
            pedir();
        }, { passive: true });
    })();

    /* ── Menú y buscador ──────────────────────────────────────────────── */
    var cabecera = document.getElementById('esCabecera'), menu = document.getElementById('esMenu'), lupa = document.getElementById('esLupa');
    var form = document.getElementById('esBuscar'), campo = document.getElementById('esBuscarCampo'), lista = document.getElementById('esSugerencias');
    menu.addEventListener('click', function () {
        var si = cabecera.classList.toggle('es-abre');
        menu.setAttribute('aria-expanded', String(si));
    });
    function cerrarLupa() { cabecera.classList.remove('es-busca'); lupa.setAttribute('aria-expanded', 'false'); }
    lupa.addEventListener('click', function () {
        var si = cabecera.classList.toggle('es-busca');
        lupa.setAttribute('aria-expanded', String(si));
        if (si) campo.focus();
    });
    if (campo.value) { cabecera.classList.add('es-busca'); lupa.setAttribute('aria-expanded', 'true'); }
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
            a.id = 'esSug' + i;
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
        if (e.key === 'Escape') { abrirLista(false); cerrarLupa(); lupa.focus(); return; }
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
    document.addEventListener('click', function (e) {
        document.querySelectorAll('.es-filtros[open]').forEach(function (f) { if (!f.contains(e.target)) f.open = false; });
    });
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        document.querySelectorAll('.es-filtros[open]').forEach(function (f) { f.open = false; f.querySelector('summary').focus(); });
        if (cabecera.classList.contains('es-abre')) { cabecera.classList.remove('es-abre'); menu.setAttribute('aria-expanded', 'false'); menu.focus(); }
    });

    /* ── Ofertas, relacionados y fotos del negocio ───────────────────── */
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
    document.querySelectorAll('[data-galeria]').forEach(function (vitrina) {
        var pista = vitrina.querySelector('[data-pista]'), minis = vitrina.querySelectorAll('[data-foto]');
        if (!pista || !minis.length) return;
        function cada() { return pista.children[1] ? pista.children[1].offsetLeft - pista.children[0].offsetLeft : pista.clientWidth; }
        minis.forEach(function (b) {
            b.addEventListener('click', function () { pista.scrollTo({ left: Number(b.dataset.foto) * cada(), behavior: quieto ? 'auto' : 'smooth' }); });
        });
        pista.addEventListener('scroll', function () {
            var n = Math.round(pista.scrollLeft / cada());
            minis.forEach(function (b, i) { if (i === n) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
        }, { passive: true });
    });
    // variantes.js marca la opción elegida con una clase; acá se avisa también al lector de pantalla.
    document.querySelectorAll('[data-variante-tipo]').forEach(function (grupo) {
        grupo.addEventListener('click', function () {
            grupo.querySelectorAll('[data-variante-opcion]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.classList.contains('kc-variante-activa'))); });
        });
    });

    /* ── Resumen del pedido ───────────────────────────────────────────── */
    var resumen = document.getElementById('esResumen'), aviso = document.getElementById('esAviso'), badge = document.getElementById('kcCarritoBadge');
    function actualizarResumen() {
        var n = badge.hidden ? 0 : Number(badge.textContent) || 0;
        resumen.hidden = n === 0;
        raiz.classList.toggle('es-con-resumen', n > 0);
        document.getElementById('esResumenCuenta').textContent = n + (n === 1 ? ' producto' : ' productos');
        var filaTotal = document.getElementById('kcDrawerTotalRow');
        document.getElementById('esResumenTotal').textContent = document.getElementById(filaTotal.hidden ? 'kcDrawerSubtotal' : 'kcDrawerTotal').textContent;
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
        document.querySelectorAll('.es-falta').forEach(function (el) {
            if (el.textContent === texto && el.hidden === !texto) return;   // está dentro de lo que se observa: sin esto se llama solo, sin fin
            el.textContent = texto;
            el.hidden = !texto;
        });
    }
    new MutationObserver(actualizarResumen).observe(badge, { childList: true, attributes: true, characterData: true });
    new MutationObserver(actualizarResumen).observe(document.getElementById('kcDrawerFootCarrito'), { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    document.getElementById('esResumenVer').addEventListener('click', function () { document.getElementById('kcBtnCarrito').click(); });
    document.addEventListener('click', function (e) {
        var b = e.target.closest('[data-carrito-agregar]');
        if (b) aviso.textContent = 'Agregado: ' + b.dataset.nombre + (b.dataset.varianteLabel ? ' (' + b.dataset.varianteLabel + ')' : '');
    });
})();
