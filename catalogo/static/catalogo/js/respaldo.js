/* Respaldo para navegadores viejos (Chrome y Edge desde el 84, y Safari o Firefox parecidos).
   Solo lo piden los que no entienden el CSS de las plantillas (ver catalogo/_respaldo.html): en un
   navegador actual este archivo ni se descarga. Lee el CSS de la plantilla, traduce lo que falta
   (color-mix, inset, aspect-ratio, :is, :has, cqw, dvh…) y lo pone en lugar del original. */
(function () {
    'use strict';
    var raiz = document.documentElement;
    function va(prop, valor) { try { return valor ? CSS.supports(prop, valor) : CSS.supports(prop); } catch (e) { return false; } }
    function vaSelector(s) { try { document.createDocumentFragment().querySelector(s); return true; } catch (e) { return false; } }
    var hay = {
        mezcla: va('color', 'color-mix(in srgb, red 50%, blue)'), seno: va('width', 'calc(sin(30deg) * 1px)'),
        inset: va('inset', '0'), logico: va('padding-inline', '0'), forma: va('aspect-ratio', '1 / 1'), clip: va('overflow', 'clip'),
        giro: va('scale', '1.1'), alto: va('height', '1dvh'), caja: va('width', '1cqw') && va('container-type', 'size'),
        es: va('selector(:is(a, b))') || vaSelector(':is(a, b)'), tiene: vaSelector(':has(a)'), foco: vaSelector(':focus-visible')
    };

    /* ── Texto ── */
    // Corta por el separador, sin entrar en paréntesis ni comillas
    function cortar(t, sep) {
        var partes = [], hondo = 0, com = '', ini = 0;
        for (var i = 0; i < t.length; i++) {
            var c = t[i];
            if (com) { if (c === '\\') i++; else if (c === com) com = ''; continue; }
            if (c === '"' || c === "'") com = c;
            else if (c === '(' || c === '[') hondo++;
            else if (c === ')' || c === ']') hondo--;
            else if (!hondo && (sep === ' ' ? /\s/.test(c) : c === sep)) { partes.push(t.slice(ini, i)); ini = i + 1; }
        }
        partes.push(t.slice(ini));
        return partes.map(function (p) { return p.trim(); }).filter(Boolean);
    }
    function cierre(t, abre) {      // dónde cierra el paréntesis que abre en `abre`
        for (var i = abre, h = 0; i < t.length; i++) { if (t[i] === '(') h++; else if (t[i] === ')' && !--h) return i; }
        return t.length;
    }
    // Reemplaza cada nombre(…) por lo que devuelva hacer(adentro)
    function funcion(t, nombre, hacer) {
        var i = 0, busca = new RegExp('(^|[^\\w-])' + nombre + '\\(', 'g'), m;
        while (busca.lastIndex = i, m = busca.exec(t)) {
            var a = m.index + m[1].length, p = a + nombre.length, f = cierre(t, p), r = hacer(t.slice(p + 1, f));
            t = t.slice(0, a) + r + t.slice(f + 1);
            i = a + r.length;
        }
        return t;
    }

    /* ── Leer el CSS ── */
    function leer(t) {
        t = t.replace(/\/\*[\s\S]*?\*\//g, '');
        var i = 0;
        function bloque() {
            var nodos = [], ini = i, com = '', hondo = 0;
            function suelto(fin) { var d = t.slice(ini, fin).trim(); if (d) nodos.push({ dec: d }); }
            for (; i < t.length; i++) {
                var c = t[i];
                if (com) { if (c === '\\') i++; else if (c === com) com = ''; continue; }
                if (c === '"' || c === "'") com = c;
                else if (c === '(') hondo++;
                else if (c === ')') hondo--;
                else if (hondo) continue;
                else if (c === ';') { suelto(i); ini = i + 1; }
                else if (c === '{') { var cab = t.slice(ini, i).trim(); i++; nodos.push({ cab: cab, hijos: bloque() }); ini = i + 1; }
                else if (c === '}') { suelto(i); return nodos; }
            }
            suelto(i);
            return nodos;
        }
        return bloque();
    }

    /* ── Selectores ── */
    var marcas = [], nMarca = 0;
    function buscar(s, desde) { try { return [].slice.call((desde || document).querySelectorAll(s)); } catch (e) { return []; } }
    function cumple(e, s) { try { return e.matches(s); } catch (x) { return false; } }
    // Para buscar en la página: sin estados ni pseudoelementos
    function quietoSel(s) {
        return s.replace(/::[\w-]+(\([^)]*\))?/g, '').replace(/:(before|after|hover|focus-visible|focus-within|focus|active|visited|target)\b/g, '')
            .replace(/:not\(\s*\)/g, '').replace(/([>+~\s]|^)(?=\s*([>+~,]|$))/g, function (m, a) { return /[>+~]/.test(a) ? a + '*' : a; }).trim() || '*';
    }
    function abrirEs(s) {       // :is(a, b) → una versión por opción
        var m = /:(is|where)\(/.exec(s);
        if (!m) return [s];
        var p = m.index + m[0].length - 1, f = cierre(s, p), antes = s.slice(0, m.index), luego = s.slice(f + 1), r = [];
        // :where() no pesa: sin la clase de adelante, el estilo base sigue perdiendo contra los demás
        if (m[1] === 'where' && /^\.[\w-]+\s+$/.test(antes)) antes = '';
        cortar(s.slice(p + 1, f), ',').forEach(function (o) {
            // la opción empieza con una etiqueta y va pegada a otra cosa: no se puede juntar, se deja sola
            r = r.concat(abrirEs(antes + o + luego));
        });
        return r;
    }
    function tieneMarca(s) {    // X:has(Y) → X[data-rh1], y la marca se pone desde acá
        return funcion(s, ':has', function (que) { return ':has(' + que + ')'; }).replace(/^/, '').split('\u0000').map(function (t) {
            var m;
            while ((m = /:has\(/.exec(t))) {
                var p = m.index + 4, f = cierre(t, p), que = t.slice(p + 1, f), marca = null;
                marcas.forEach(function (x) { if (x.que === que) marca = x; });
                if (!marca) marcas.push(marca = { que: que, nombre: 'data-rh' + (++nMarca), bases: [] });
                // el pedazo de selector al que se le pregunta
                var antes = t.slice(0, m.index).replace(/:not\($/, ''), h = 0, k = antes.length;
                while (k > 0) { var c = antes[k - 1]; if (c === ')') h++; else if (c === '(') h--; else if (!h && /[\s>+~,]/.test(c)) break; k--; }
                var base = quietoSel(antes.slice(k) || '*');
                if (marca.bases.indexOf(base) < 0) marca.bases.push(base);
                t = t.slice(0, m.index) + '[' + marca.nombre + ']' + t.slice(f + 1);
            }
            return t;
        }).join('');
    }
    function selector(s) {
        var l = cortar(s, ',');
        if (!hay.es) l = [].concat.apply([], l.map(abrirEs));
        if (!hay.tiene) l = l.map(tieneMarca);
        if (!hay.es) l = l.map(function (x) { return funcion(x, ':not', function (a) { return cortar(a, ',').map(function (y) { return ':not(' + y + ')'; }).join(''); }); });
        if (!hay.foco) l = l.map(function (x) { return x.replace(/:focus-visible/g, ':focus'); });
        return l;
    }
    function ponerMarcas() {
        marcas.forEach(function (m) {
            m.bases.forEach(function (b) {
                buscar(b).forEach(function (e) {
                    var si = cortar(m.que, ',').some(function (q) {
                        if (q[0] === '+') return !!e.nextElementSibling && cumple(e.nextElementSibling, q.slice(1).trim());
                        return buscar(q[0] === '>' ? ':scope ' + q : q, e).length > 0;
                    });
                    if (si !== e.hasAttribute(m.nombre)) { if (si) e.setAttribute(m.nombre, ''); else e.removeAttribute(m.nombre); }
                });
            });
        });
    }

    /* ── Colores (color-mix) y ángulos (sin, cos): se calculan con los valores del elemento ── */
    var pincel, leidos = {};
    function rgba(c) {
        if (leidos[c]) return leidos[c];
        pincel.style.color = '';
        pincel.style.color = c;
        if (!pincel.style.color) return null;
        var n = getComputedStyle(pincel).color.match(/[\d.]+/g).map(Number);
        return (leidos[c] = [n[0], n[1], n[2], n.length > 3 ? n[3] : 1]);
    }
    function variables(t, estilo, tope) {
        return funcion(t, 'var', function (a) {
            var c = a.indexOf(','), n = (c < 0 ? a : a.slice(0, c)).trim(), v = estilo.getPropertyValue(n).trim();
            if (!v) v = c < 0 ? '' : a.slice(c + 1).trim();
            return tope > 12 ? v : variables(v, estilo, (tope || 0) + 1);
        });
    }
    function mezclar(a, estilo) {
        var p = cortar(variables(a, estilo), ',').slice(1).map(function (x) {
            x = mezclas(x, estilo).replace(/currentcolor/i, estilo.color);
            var pct = null;
            x = cortar(x, ' ').filter(function (y) { if (/^[\d.]+%$/.test(y)) { pct = parseFloat(y) / 100; return false; } return true; }).join(' ');
            return { c: rgba(x), p: pct };
        });
        if (p.length < 2 || !p[0].c || !p[1].c) return 'transparent';
        var u = p[0].p, d = p[1].p;
        if (u === null) u = d === null ? 0.5 : 1 - d;
        if (d === null) d = 1 - u;
        var suma = u + d || 1, opaco = Math.min(1, suma);
        u /= suma; d /= suma;
        var al = p[0].c[3] * u + p[1].c[3] * d;
        var canal = function (i) { return al ? Math.round((p[0].c[i] * p[0].c[3] * u + p[1].c[i] * p[1].c[3] * d) / al) : 0; };
        return 'rgba(' + canal(0) + ',' + canal(1) + ',' + canal(2) + ',' + +(al * opaco).toFixed(3) + ')';
    }
    function mezclas(t, estilo) { return funcion(t, 'color-mix', function (a) { return mezclar(a, estilo); }); }
    function cuenta(t) {        // calc() de números y grados → radianes
        t = t.replace(/calc/g, '').replace(/([\d.]+)deg/g, '($1*' + Math.PI / 180 + ')').replace(/([\d.]+)rad/g, '$1');
        return /^[\d\s.,+\-*/()e]+$/.test(t.replace(/\b(min|max)\(/g, '(')) ? Function('return ' + t.replace(/\b(min|max)\(/g, 'Math.$1('))() : 0;
    }
    function resolver(v, estilo) {
        if (!hay.mezcla) v = mezclas(v, estilo);
        if (!hay.seno) ['sin', 'cos'].forEach(function (f) { v = funcion(v, f, function (a) { return Math[f](cuenta(variables(a, estilo))).toFixed(4); }); });
        return v;
    }
    function depende(v) { return !hay.mezcla && v.indexOf('color-mix(') >= 0 || !hay.seno && /(^|[^\w-])(sin|cos)\(/.test(v); }

    /* ── Declaraciones ── */
    var lados = ['top', 'right', 'bottom', 'left'];
    function cuatro(v) { var p = cortar(v, ' '); return [p[0], p[1] || p[0], p[2] || p[0], p[3] || p[1] || p[0]]; }
    function medidas(v) {
        if (!hay.alto) v = v.replace(/(\d)[dsl]v(h|w)\b/g, '$1v$2');
        if (!hay.caja) v = v.replace(/(-?[\d.]+)cq(w|h|i|b)\b/g, function (m, n, e) { return 'calc(' + n + ' * var(--r-cq' + (e === 'h' || e === 'b' ? 'h, 1vh' : 'w, 1vw') + '))'; });
        return v;
    }
    function traducir(d, giros) {        // una declaración → las que entienda este navegador
        var k = d.indexOf(':');
        if (k < 0) return [d];
        var p = d.slice(0, k).trim(), v = medidas(d.slice(k + 1).trim()), imp = /\s*!important$/.test(v) ? ' !important' : '';
        var limpio = imp ? v.replace(/\s*!important$/, '') : v, q;
        if (!hay.inset && p === 'inset') return cuatro(limpio).map(function (x, i) { return lados[i] + ':' + x + imp; });
        if (!hay.logico && (q = /^(inset|margin|padding)-(inline|block)$/.exec(p))) {
            var par = cortar(limpio, ' ');
            return (q[2] === 'inline' ? ['left', 'right'] : ['top', 'bottom']).map(function (l, i) { return (q[1] === 'inset' ? '' : q[1] + '-') + l + ':' + (par[i] || par[0]) + imp; });
        }
        if (!hay.clip && p === 'overflow-x' && limpio === 'clip') return [];       // hidden rompería lo pegajoso y los márgenes: lo recorta la página
        if (!hay.clip && /^overflow/.test(p)) v = v.replace(/\bclip\b/, 'hidden');
        if (!hay.forma) {
            if (p === 'aspect-ratio') return ['--r-forma:' + (limpio === 'auto' ? 0 : limpio) + imp];
            if (p === 'height') return [p + ':' + v, '--r-alto:' + (limpio === 'auto' ? 0 : 1) + imp];
        }
        if (!hay.giro) {
            if (/^(translate|rotate|scale)$/.test(p)) { giros[p] = limpio === 'none' ? '' : p + '(' + cortar(limpio, ' ').join(',') + ')'; giros.imp = imp; return []; }
            if (p === 'transform') { giros.transform = limpio === 'none' ? '' : limpio; giros.imp = imp; return []; }
            if (/^transition(-property)?$/.test(p)) v = v.replace(/(^|[\s,])(translate|rotate|scale)(?=[\s,]|$)/g, '$1transform');
        }
        return [p + ':' + v];
    }
    // Una regla puede poner translate y otra transform, y tienen que sumarse: cada una deja su parte en una variable
    var partes = ['translate', 'rotate', 'scale', 'transform'], sumaGiros = false;
    function declaraciones(hijos, enCuadro) {
        var giros = {}, r = [];
        hijos.forEach(function (h) { if (h.dec) r = r.concat(traducir(h.dec, giros)); });
        var toca = partes.filter(function (p) { return p in giros; });
        if (toca.length && sumaGiros && !enCuadro) {
            toca.forEach(function (p) { r.push('--r-' + p + ':' + (giros[p] || ' ') + giros.imp); });
            r.push('transform:' + partes.map(function (p) { return 'var(--r-' + p + ',)'; }).join(' ') + giros.imp);
        } else if (toca.length) r.push('transform:' + (partes.map(function (p) { return giros[p]; }).filter(Boolean).join(' ') || 'none') + giros.imp);
        return r;
    }

    /* ── Escribir ── */
    var cajas = [], preguntas = [], formas = [], nRegla = 0;
    function agrupar(sels, decs) {      // si el color cambia según dónde esté el elemento, una regla por grupo
        var propias = decs.filter(depende), fijas = decs.filter(function (d) { return !depende(d); });
        if (!propias.length) return sels.join(',') + '{' + decs.join(';') + '}';
        var grupos = {}, orden = [], n = ++nRegla, els = [];
        sels.forEach(function (s) { els = els.concat(s === ':root' ? [raiz] : buscar(quietoSel(s))); });
        if (!els.length) els = [document.body];
        els.slice(0, 500).forEach(function (e) {
            var est = getComputedStyle(e), t = propias.map(function (d) { return resolver(d, est); }).join(';');
            if (!grupos[t]) { grupos[t] = []; orden.push(t); }
            grupos[t].push(e);
        });
        orden.sort(function (a, b) { return grupos[b].length - grupos[a].length; });
        var css = sels.join(',') + '{' + fijas.concat(orden[0]).join(';') + '}';
        orden.slice(1, 40).forEach(function (t, i) {
            var m = 'data-r' + n + '-' + i;
            grupos[t].forEach(function (e) { e.setAttribute(m, ''); puestas.push([e, m]); });
            css += sels.map(function (s) { return pegar(s, '[' + m + ']'); }).join(',') + '{' + t + '}';
        });
        return css;
    }
    function pegar(s, extra) { var m = /::[\w-]+(\([^)]*\))?$|:(before|after)$/.exec(s); return m ? s.slice(0, m.index) + extra + m[0] : s + extra; }
    var puestas = [];
    function escribir(nodos, dentro) {
        return nodos.map(function (n) {
            if (n.dec) return n.dec + ';';
            if (n.cab[0] === '@') {
                if (!hay.caja && /^@container/.test(n.cab)) {
                    var q = /^@container\s*([\w-]*)\s*(\(.*\))$/.exec(n.cab), c = q && /\(\s*(min|max)-width\s*:\s*([^)]+)\)/.exec(q[2]);
                    if (!c) return '';
                    return n.hijos.map(function (h) {
                        var m = 'data-rc' + (++nRegla), sels = selector(h.cab);
                        preguntas.push({ sels: sels.map(quietoSel), marca: m, nombre: q[1], tope: c[1], medida: c[2] });
                        return agrupar(sels.map(function (s) { return pegar(s, '[' + m + ']'); }), declaraciones(h.hijos));
                    }).join('\n');
                }
                if (/^@(font-face|page|property)/.test(n.cab)) return n.cab + '{' + escribir(n.hijos) + '}';
                if (/keyframes/.test(n.cab)) return n.cab + '{' + n.hijos.map(function (h) { return h.cab + '{' + resolver(declaraciones(h.hijos, true).join(';'), getComputedStyle(document.body)) + '}'; }).join('') + '}';
                return medidas(n.cab) + '{' + escribir(n.hijos) + '}';
            }
            var sels = selector(n.cab);
            n.hijos.forEach(function (h) {
                var d = h.dec || '', m;
                if (!hay.caja && (m = /^container(-type)?\s*:\s*(.+)$/.exec(d)) && !/normal/.test(d)) cajas.push({ sels: sels.map(quietoSel), nombre: m[1] ? '' : m[2].split('/')[0].trim() });
                if (!hay.forma && /^aspect-ratio\s*:/.test(d)) formas = formas.concat(sels.map(quietoSel));
            });
            return agrupar(sels, declaraciones(n.hijos));
        }).join('\n');
    }

    /* ── Medidas que el navegador no sabe sacar solo ── */
    var vistas = [];
    function medirCajas() {
        vistas = [];
        cajas.forEach(function (c) { c.sels.forEach(function (s) { buscar(s).forEach(function (e) {
            vistas.push({ e: e, nombre: c.nombre });
            var est = getComputedStyle(e), w = e.clientWidth - parseFloat(est.paddingLeft) - parseFloat(est.paddingRight), h = e.clientHeight - parseFloat(est.paddingTop) - parseFloat(est.paddingBottom);
            if (!w) return;
            e.style.setProperty('--r-cqw', w / 100 + 'px');
            e.style.setProperty('--r-cqh', h / 100 + 'px');
            observar(e);
        }); }); });
        var rem = parseFloat(getComputedStyle(raiz).fontSize);
        preguntas.forEach(function (p) {
            var n = parseFloat(p.medida) * (/rem|em/.test(p.medida) ? rem : 1);
            p.sels.forEach(function (s) { buscar(s).forEach(function (e) {
                var caja = null, a = e.parentElement;
                while (a && !caja) { vistas.forEach(function (v) { if (v.e === a && (!p.nombre || v.nombre === p.nombre)) caja = a; }); a = a.parentElement; }
                var w = caja ? caja.clientWidth : 0, si = !!caja && (p.tope === 'min' ? w >= n : w <= n);
                if (si) e.setAttribute(p.marca, ''); else e.removeAttribute(p.marca);
            }); });
        });
    }
    function medirFormas() {
        var els = [], datos;
        formas.forEach(function (s) { buscar(s).forEach(function (e) { if (els.indexOf(e) < 0) els.push(e); }); });
        els.forEach(function (e) { if (e.dataset.rForma) { e.style.height = e.style.width = ''; delete e.dataset.rForma; } });
        // De afuera hacia adentro: el alto de uno puede cambiar el ancho del que tiene dentro
        els.forEach(function (e) {
            var est = getComputedStyle(e), f = est.getPropertyValue('--r-forma').trim().split('/').map(parseFloat), r = f[0] / (f[1] || 1);
            if (!r || est.getPropertyValue('--r-alto').trim() === '1' || !e.offsetWidth) return;
            datos = e.offsetWidth / r;
            e.dataset.rForma = '1';
            e.style.height = datos.toFixed(2) + 'px';
            if (est.boxSizing !== 'border-box') e.style.height = Math.max(0, 2 * datos - e.offsetHeight).toFixed(2) + 'px';
            if (est.overflow === 'visible' && e.tagName !== 'IMG' && e.scrollHeight > e.offsetHeight + 2) e.style.height = 'auto';
        });
    }
    var espera, ojo = window.ResizeObserver && new ResizeObserver(function () { luego(); });
    function observar(e) { if (ojo) ojo.observe(e); }
    function acomodar() {
        espera = 0;
        if (!hay.tiene) ponerMarcas();
        if (!hay.caja) medirCajas();
        if (!hay.forma) medirFormas();
    }
    function luego() { if (!espera) espera = requestAnimationFrame(acomodar); }

    /* ── Todo junto ── */
    var hojas = [], temas = '';
    function usaGiros(l) { return l.some(function (n) { return n.dec ? /^(translate|rotate|scale)\s*:/.test(n.dec) : usaGiros(n.hijos); }); }
    function vestir() {
        if (!pincel) { pincel = document.createElement('i'); pincel.hidden = true; document.body.appendChild(pincel); }
        puestas.forEach(function (p) { p[0].removeAttribute(p[1]); });
        puestas = []; marcas = []; cajas = []; preguntas = []; formas = []; nMarca = nRegla = 0;
        // Primero las variables de :root que son una mezcla: el editor las cambia en vivo
        [].slice.call(raiz.style).forEach(function (p) {
            var v = raiz.style.getPropertyValue(p);
            if (p.indexOf('--') === 0 && depende(v)) raiz.style.setProperty(p, resolver(v, getComputedStyle(raiz)));
        });
        // Se leen los colores con el CSS original puesto y recién después se cambia todo de una vez
        hojas.forEach(function (h) { if (h.nueva) { h.nueva.disabled = true; h.el.disabled = false; } });
        sumaGiros = !hay.giro && hojas.some(function (h) { return usaGiros(h.nodos); });
        var textos = hojas.map(function (h) { return escribir(h.nodos); });
        hojas.forEach(function (h, i) {
            if (!h.nueva) { h.nueva = document.createElement('style'); h.nueva.setAttribute('data-respaldo', ''); h.el.parentNode.insertBefore(h.nueva, h.el.nextSibling); }
            h.nueva.textContent = (i ? '' : (hay.forma ? '' : '*{--r-forma:0;--r-alto:0}') + (hay.clip ? '' : 'html{overflow-x:hidden}') + (sumaGiros ? '*,::before,::after{--r-translate: ;--r-rotate: ;--r-scale: ;--r-transform: }' : '')) + textos[i];
            h.nueva.disabled = false;
            h.el.disabled = true;
        });
        acomodar();
        temas = raiz.getAttribute('style') + raiz.getAttribute('data-theme');
    }
    function mostrar() { raiz.style.visibility = ''; temas = raiz.getAttribute('style') + raiz.getAttribute('data-theme'); }
    raiz.style.visibility = 'hidden';
    var apuro = setTimeout(mostrar, 4000);

    var pedidas = new Promise(function (listo) {
        if (document.readyState !== 'loading') listo(); else document.addEventListener('DOMContentLoaded', listo);
    }).then(function () {
        return Promise.all([].slice.call(document.querySelectorAll('link[rel="stylesheet"], style')).map(function (el) {
            if (el.tagName === 'STYLE') return { el: el, nodos: leer(el.textContent) };
            if (new URL(el.href).origin !== location.origin) return null;      // las letras de Google no hacen falta
            return fetch(el.href).then(function (r) { return r.ok ? r.text() : Promise.reject(); }).then(function (t) {
                return { el: el, nodos: leer(t.replace(/url\(\s*(['"]?)(?!data:|#|https?:|\/)([^'")]+)\1\s*\)/g, function (m, c, u) { return 'url("' + new URL(u, el.href).href + '")'; })) };
            }).catch(function () { return null; });
        }));
    });
    pedidas.then(function (l) {
        hojas = l.filter(Boolean);
        vestir();
        clearTimeout(apuro);
        mostrar();
        window.dispatchEvent(new Event('resize'));          // las portadas se vuelven a medir
        window.dispatchEvent(new Event('catalogo:respaldo'));
        document.fonts && document.fonts.ready.then(luego);
        window.addEventListener('load', luego);
        window.addEventListener('resize', luego);
        document.addEventListener('change', luego);
        document.addEventListener('toggle', luego, true);
        // Productos que llegan después (filtros, carrito)
        var agregado;
        new MutationObserver(function () { clearTimeout(agregado); agregado = setTimeout(luego, 60); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open', 'class'] });
        // Modo oscuro, o colores que el editor prueba en vivo
        var tarde;
        new MutationObserver(function () {
            if (raiz.getAttribute('style') + raiz.getAttribute('data-theme') === temas) return;
            clearTimeout(tarde); tarde = setTimeout(vestir, 80);
        }).observe(raiz, { attributes: true, attributeFilter: ['style', 'data-theme'] });
    }).catch(function (e) { clearTimeout(apuro); mostrar(); console.warn('Respaldo:', e); });
})();
