/* Plantilla Imprenta: letra de afiche, tapa, fotos, láminas, índice, buscador y talón.
   La revista 3D vive aparte (imprenta-revista.js) y se carga al final, solo si
   el equipo puede mostrarla; si no, queda la tapa plana que dibuja este archivo. */
(function () {
    'use strict';

    var archivo = document.currentScript;
    var quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var apilada = window.matchMedia('(max-width: 1099px) and (orientation: portrait)');   // portada en una columna (igual en imprenta.css)
    document.documentElement.classList.add('im-js');

    /* ── Letra de afiche ────────────────────────────────────────────────
       Como con los tipos de madera: cada renglón llena el ancho eligiendo una
       letra más angosta o más ancha, sin estirarla. */
    var SUELTAS = /^(de|del|la|las|los|el|lo|y|e|o|&|a|al|en|con|para|por|un|una|su|tu)$/i;

    var CON_TILDE = /[áéíóúüñ]/i;   // en mayúsculas, la tilde necesita su lugar

    function renglones(texto, maximo) {
        var grupos = [], pendiente = '';
        texto.trim().split(/\s+/).forEach(function (palabra) {
            if (SUELTAS.test(palabra)) { pendiente += palabra + ' '; return; }
            grupos.push(pendiente + palabra);
            pendiente = '';
        });
        if (pendiente) grupos.push((grupos.pop() || '') + ' ' + pendiente.trim());
        while (grupos.length > maximo) {
            var mejor = 0;
            for (var i = 1; i < grupos.length - 1; i++) {
                if ((grupos[i] + grupos[i + 1]).length < (grupos[mejor] + grupos[mejor + 1]).length) mejor = i;
            }
            grupos.splice(mejor, 2, grupos[mejor] + ' ' + grupos[mejor + 1]);
        }
        return grupos;
    }

    function ajustar(el) {
        var texto = el.dataset.texto || el.textContent.trim();
        if (!texto) return;
        el.dataset.texto = texto;
        var enPortada = el.closest('.im-portada'), largo = apilada.matches && texto.length > 40 ? 2 : 0;   // en el celular, un nombre largo va en más renglones
        var grupos = renglones(texto, (Number(el.dataset.ajuste) || 3) + largo);
        el.textContent = '';
        var lineas = grupos.map(function (g, i) {
            var s = document.createElement('span');
            s.className = 'im-linea' + (i && CON_TILDE.test(g) ? ' im-linea--tilde' : '');
            s.textContent = g;
            if (i) el.appendChild(document.createTextNode(' '));
            el.appendChild(s);
            return s;
        });
        var ancho = el.clientWidth;
        if (!ancho) return;
        // Alto parejo entre renglones; solo cambia si la letra no da más de sí.
        var tope = Math.min(ancho * 0.42, window.innerHeight * (enPortada ? (apilada.matches ? 0.24 : 0.5) : 0.42) / lineas.length / 0.86);
        function medir(s, stretch) {
            s.style.fontSize = '100px';
            s.style.fontStretch = stretch + '%';
            return s.getBoundingClientRect().width / 100;
        }
        lineas.forEach(function (s) {
            var angosto = medir(s, 62), ancha = medir(s, 125);
            var cuerpo = Math.min(Math.max(tope, ancho / ancha), ancho / angosto);
            if (cuerpo > tope * 1.6) cuerpo = tope * 1.6;
            var stretch = Math.min(125, Math.max(62, 62 + 63 * (ancho / cuerpo - angosto) / (ancha - angosto || 1)));
            var real = medir(s, stretch);
            cuerpo = Math.min(cuerpo, ancho / real);
            s.style.fontSize = cuerpo + 'px';
            s.style.fontSize = Math.min(cuerpo, cuerpo * ancho / s.getBoundingClientRect().width) + 'px';
        });
    }

    var ajustables = Array.prototype.slice.call(document.querySelectorAll('[data-ajuste]'));
    function ajustarTodo() { ajustables.forEach(ajustar); }

    // El panel de configuración cambia los títulos en vivo: se vuelven a componer.
    var titulo = document.getElementById('kcHeroTitulo');
    [titulo, document.getElementById('kcInstTitulo')].forEach(function (el) {
        if (!el || !('MutationObserver' in window)) return;
        new MutationObserver(function () {
            if (el.querySelector('.im-linea') || !el.textContent.trim()) return;
            delete el.dataset.texto;
            ajustar(el);
        }).observe(el, { childList: true });
    });

    /* ── Fotos ──────────────────────────────────────────────────────────
       Fondo claro: el producto se troquela (queda con su borde blanco) y se
       apoya sobre la tinta sin que cambien sus colores. Foto con fondo propio:
       llena el marco. Si no se puede leer la imagen (otro dominio), queda
       sobre el papel, que también respeta los colores. */
    var LADO = 300, AIRE = 16, RECORTES = new Map(), taller = null, encargos = [];

    // El recorte se calcula aparte (imprenta-troquel.js) para no trabar la página.
    function encargar(datos) {
        return new Promise(function (listo) {
            if (!taller) {
                taller = new Worker(archivo.dataset.troquel);
                taller.onmessage = function (e) { encargos.shift()(e.data); };
                taller.onerror = function () { encargos.splice(0).forEach(function (f) { f(null); }); };
            }
            encargos.push(listo);
            taller.postMessage({ pixeles: datos.data.buffer, ancho: datos.width, alto: datos.height, aire: AIRE }, [datos.data.buffer]);
        });
    }

    // Promesa con la silueta (lienzo con transparencia, en la proporción de la foto),
    // 'llena' o null si no se puede leer.
    function troquel(img) {
        if (!RECORTES.has(img.src)) RECORTES.set(img.src, img.decode().then(function () {
            var escala = LADO / Math.max(img.naturalWidth, img.naturalHeight);
            var a = Math.max(8, Math.round(img.naturalWidth * escala)), b = Math.max(8, Math.round(img.naturalHeight * escala));
            var c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
            c.width = a + AIRE * 2;      // borde blanco extra: el corte también rodea lo que roza el límite de la foto
            c.height = b + AIRE * 2;
            x.fillStyle = '#fff';
            x.fillRect(0, 0, c.width, c.height);
            x.drawImage(img, AIRE, AIRE, a, b);
            return encargar(x.getImageData(0, 0, c.width, c.height)).then(function (r) {
                if (!r || r === 'llena') return r;
                c.width = a;
                c.height = b;
                x.putImageData(new ImageData(new Uint8ClampedArray(r), a + AIRE * 2, b + AIRE * 2), -AIRE, -AIRE);
                return c;
            });
        }).catch(function () { return null; }));
        return RECORTES.get(img.src);
    }

    function clasificar(img) {
        var marco = img.closest('.im-foto, .im-sumando');
        troquel(img).then(function (t) {
            if (t === 'llena') { marco.classList.add('im-llena'); return; }
            if (!t) marco.classList.add('im-entera');   // no se pudo leer: va la foto tal cual
            if (!t || !marco.classList.contains('im-sobretinta')) return;   // sobre papel alcanza con multiplicar
            var p = t.getContext('2d').getImageData(0, 0, t.width, t.height).data, izq = t.width, der = 0, sup = t.height, inf = 0;
            for (var y = 0, k = 3; y < t.height; y++) for (var x = 0; x < t.width; x++, k += 4) if (p[k] > 40) { izq = Math.min(izq, x); der = Math.max(der, x + 1); sup = Math.min(sup, y); inf = Math.max(inf, y + 1); }
            if (der <= izq) { marco.classList.add('im-entera'); return; }
            // El lugar que ocupa el producto en la foto, para que llene su marco (ver .im-troquel en imprenta.css)
            var lugar = { prop: t.height / t.width, bw: Math.max(0.4, (der - izq) / t.width), bh: Math.max(0.4, (inf - sup) / t.height), cx: (izq + der) / 2 / t.width, vacio: 1 - inf / t.height };
            Object.keys(lugar).forEach(function (n) { img.style.setProperty('--' + n, lugar[n].toFixed(4)); });
            t.toBlob(function (archivoPng) {
                var silueta = new Image();
                silueta.src = URL.createObjectURL(archivoPng);
                silueta.decode().then(function () {      // recién con la silueta lista, para que la foto no desaparezca
                    img.style.webkitMaskImage = img.style.maskImage = 'url(' + silueta.src + ')';
                    marco.classList.add('im-troquel');
                }, function () { marco.classList.add('im-entera'); });
            });
        });
    }
    document.querySelectorAll('.im-foto img, .im-sumando img').forEach(function (img) {
        if (img.complete && img.naturalWidth) clasificar(img);
        else img.addEventListener('load', function () { clasificar(img); }, { once: true });
    });

    /* ── Páginas impresas (lienzos 2D) ──────────────────────────────────
       La tapa y las hojas de la revista se dibujan con los datos del negocio. */
    var ANCHOS = [[62.5, 'extra-condensed'], [75, 'condensed'], [87.5, 'semi-condensed'], [100, 'normal'], [112.5, 'semi-expanded'], [125, 'expanded']];

    function letra(x, cuerpo, ancho, peso) { x.font = (peso || 900) + ' ' + (ancho || 'extra-condensed') + ' ' + cuerpo + 'px Archivo, sans-serif'; }

    // Letra de `cuerpo`, o más chica si el texto no entra en `w`.
    function entra(x, texto, cuerpo, w, ancho, peso) { letra(x, cuerpo, ancho, peso); letra(x, Math.min(cuerpo, cuerpo * w / x.measureText(texto).width), ancho, peso); }

    function parrafo(x, texto, px, py, w, alto, maximo) {
        var renglon = '', y = py, puestos = 0;
        texto.split(/\s+/).forEach(function (palabra) {
            var prueba = renglon ? renglon + ' ' + palabra : palabra;
            if (renglon && x.measureText(prueba).width > w) { if (puestos++ < maximo) x.fillText(renglon, px, y); y += alto; renglon = palabra; } else renglon = prueba;
        });
        if (puestos < maximo) x.fillText(renglon, px, y);
    }

    // Compone `texto` en renglones que llenan `w`; devuelve el alto usado y el del último renglón.
    // Con `repartir`, el aire que sobra de `altoMax` va entre los renglones.
    function afiche(x, texto, px, py, w, altoMax, maximo, repartir) {
        var y = py, grupos = renglones(texto.toLocaleUpperCase('es').replace(/(\d)X(\d)/g, '$1x$2'), maximo || 3);
        var tope = altoMax / grupos.length / 0.8;
        x.textBaseline = 'alphabetic';
        var lineas = grupos.map(function (g) {
            var elegido = null;
            ANCHOS.forEach(function (a) {
                letra(x, 100, a[1]);
                var cuerpo = w / x.measureText(g).width * 100;
                if (!elegido || Math.abs(cuerpo - tope) < Math.abs(elegido[0] - tope)) elegido = [cuerpo, a[1]];
            });
            var cuerpo = Math.min(elegido[0], tope * 1.25);
            return { texto: g, cuerpo: cuerpo, ancho: elegido[1], sube: cuerpo * (CON_TILDE.test(g) ? 0.88 : 0.74) };
        });
        var usado = lineas.reduce(function (s, l) { return s + l.sube + l.cuerpo * 0.06; }, 0);
        var aire = repartir && lineas.length > 1 ? Math.max(0, altoMax - usado) / (lineas.length - 1) : 0;
        lineas.forEach(function (l) {
            letra(x, l.cuerpo, l.ancho);
            y += l.sube;
            x.fillText(l.texto, px - l.cuerpo * 0.02, y);
            y += l.cuerpo * 0.06 + aire;
        });
        return { alto: y - py, ultimo: lineas[lineas.length - 1].sube };
    }

    // `f` es lo que devuelve cargar(): la imagen y su corte.
    function foto(x, f, px, py, w, h) {
        if (!f) return;
        var img = f.img, t = f.corte, llena = t === 'llena', r = (llena ? Math.max : Math.min)(w / img.naturalWidth, h / img.naturalHeight);
        var iw = img.naturalWidth * r, ih = img.naturalHeight * r;
        if (t && !llena) {
            var c = document.createElement('canvas'), y = c.getContext('2d');
            c.width = Math.round(iw);
            c.height = Math.round(ih);
            y.imageSmoothingQuality = 'high';
            y.drawImage(t, 0, 0, c.width, c.height);
            y.globalCompositeOperation = 'source-in';
            y.drawImage(img, 0, 0, c.width, c.height);
            x.drawImage(c, px + (w - iw) / 2, py + (h - ih) / 2);
            return;
        }
        x.save();
        x.beginPath();
        x.rect(px, py, w, h);
        x.clip();
        x.drawImage(img, px + (w - iw) / 2, py + (h - ih) / 2, iw, ih);
        x.restore();
    }

    function trama(x, color, px, py, w, h, paso) {   // semitono: los puntos crecen hacia abajo
        x.save();
        x.globalCompositeOperation = 'multiply';
        x.fillStyle = color;
        x.beginPath();
        for (var fila = 0, y = py; y < py + h; y += paso / 2, fila++) {
            var radio = paso * 0.5 * Math.pow((y - py) / h, 1.4);
            if (radio < 0.6) continue;
            for (var cx = px + (fila % 2 ? paso / 2 : 0); cx <= px + w + paso; cx += paso) { x.moveTo(cx + radio, y); x.arc(cx, y, radio, 0, 6.3); }
        }
        x.fill();
        x.restore();
    }

    var W = 1000, H = 1300, M = 56;
    function hoja(lienzo, fondo) {
        var c = lienzo || document.createElement('canvas');
        c.width = W;
        c.height = H;
        var x = c.getContext('2d');
        x.fillStyle = fondo;
        x.fillRect(0, 0, W, H);
        return x;
    }

    function dibujarTapa(d, img) {
        var t = d.tintas, x = hoja(document.getElementById('imTapa'), t.papel), tapa = d.tapa || {};
        var claro = !img || img.corte !== 'llena';
        x.fillStyle = t.t1;
        var arriba = M;
        if (d.edicion) { x.textBaseline = 'alphabetic'; entra(x, d.edicion, 40, W - M * 2, 'normal', 700); x.fillText(d.edicion, M, M + 24); arriba += 54; }
        var nombre = afiche(x, d.nombre, M, arriba, W - M * 2, 290, 3);
        if (d.frase) { entra(x, d.frase, 62, W - M * 2, 'condensed', 800); x.fillText(d.frase, M, arriba + nombre.alto + 60); nombre.alto += 78; nombre.ultimo = 0; }
        var y = arriba + nombre.alto + 26, pisa = Math.min(60, nombre.ultimo * 0.3 + 26);   // el producto pisa apenas el nombre
        if (img && !claro) {
            foto(x, img, 0, y, W, H - y);
        } else {
            x.fillStyle = t.t2;
            x.beginPath();
            x.arc(W * 0.54, y + 560, 560, 0, 6.3);
            x.fill();
            x.fillRect(0, y + 560, W, H);
            trama(x, t.t2, 0, H - 420, W, 420, 22);
            if (img) foto(x, img, W * 0.12, y - pisa, W * 0.9, H - y + pisa - 100);
        }
        if (tapa.precio) {
            var cuerpo = 330;
            letra(x, cuerpo);
            cuerpo = Math.min(cuerpo, cuerpo * (W * 0.74) / x.measureText(tapa.precio).width);
            letra(x, cuerpo);
            var pw = x.measureText(tapa.precio).width;
            if (img && !claro) { x.fillStyle = t.t2; x.fillRect(0, H - M - cuerpo * 0.8 - 30, pw + M * 2, cuerpo * 0.8 + M + 30); x.fillStyle = t.sobre; }
            else {
                // Borde del papel alrededor del precio: se lee sobre cualquier producto
                x.lineJoin = 'round';
                x.lineWidth = 26;
                x.strokeStyle = t.papel;
                x.strokeText(tapa.precio, M - cuerpo * 0.02, H - M);
                x.fillStyle = t.t1;
            }
            x.fillText(tapa.precio, M - cuerpo * 0.02, H - M);
            if (tapa.sello) {
                letra(x, 150);
                var sw = x.measureText(tapa.sello).width + 44;
                x.fillStyle = t.t1;
                x.fillRect(M, H - M - cuerpo * 0.74 - 190, sw, 150);
                x.fillStyle = t.papel;
                x.fillText(tapa.sello, M + 22, H - M - cuerpo * 0.74 - 62);
            }
        } else if (!img && d.categorias.length) {
            x.fillStyle = t.sobre;
            afiche(x, d.categorias.slice(0, 4).join(' '), M, H - 560, W - M * 2, 480, 4);
        }
        return x.canvas;
    }

    // Las dos caras de la hoja suelta van en tinta 1: se distingue al levantar la tapa.
    function paginaProducto(d, p, img, disco) {   // una sola idea: foto, precio enorme y nombre
        var t = d.tintas, x = hoja(null, t.t1), texto = t.t2_t1;
        x.fillStyle = t.t2;
        if (disco) { x.beginPath(); x.arc(W / 2, 610, 350, 0, 6.3); x.fill(); }
        else x.fillRect(0, 440, W, 400);
        x.fillStyle = texto;
        if (p.sello) afiche(x, p.sello, M, M, W * 0.62, 260, 1);
        if (!img) { x.fillStyle = t.sobre; afiche(x, p.nombre, M + 60, 460, W - M * 2 - 120, 330, 3); }
        foto(x, img, M, 270, W - M * 2, 670);
        x.fillStyle = texto;
        letra(x, 44, 'normal', 650);
        var nombre = p.nombre;
        while (x.measureText(nombre).width > W - M * 2 && nombre.length > 8) nombre = nombre.replace(/…$/, '').slice(0, -1).trim() + '…';
        x.fillText(nombre, M, 1012);
        if (p.precio) afiche(x, p.precio, M, 1042, W - M * 2, 210, 1);
        return x.canvas;
    }

    function paginaIndice(d) {
        var t = d.tintas, x = hoja(null, t.papel);
        x.fillStyle = t.t1;
        afiche(x, d.categorias.join(' ') || d.nombre, M, M, W - M * 2, H - M * 2, 7, true);
        return x.canvas;
    }

    function paginaGrilla(d, fichas, imagenes) {
        var t = d.tintas, x = hoja(null, t.papel), w = (W - M * 2 - 40) / 2, h = (H - M * 2 - 40) / 2;
        fichas.forEach(function (p, i) {
            var px = M + (i % 2) * (w + 40), py = M + ((i / 2) | 0) * (h + 40);
            var entintada = i === 0 || i === 3;
            if (entintada) { x.fillStyle = t.t2; x.fillRect(px, py + h * 0.3, w, h * 0.7); }
            foto(x, imagenes[i], px + 16, py, w - 32, h - 130);
            x.fillStyle = entintada ? t.sobre : t.t1;
            var dice = p.precio || p.nombre;
            entra(x, dice, 100, w - 36);
            x.fillText(dice, px + 18, py + h - 26);
        });
        return x.canvas;
    }

    function paginaFoto(d, p, img) {   // lo que quiera contar el negocio: una foto a página entera y, si hay, su texto
        var t = d.tintas, x = hoja(null, t.t2), alto = (p.titulo ? 130 : 0) + (p.texto ? 190 : 0);
        if (img) {
            x.drawImage(recuadro(img.img, W, H - (alto && alto + M)), 0, 0);
            if (!alto) return x.canvas;
            x.fillStyle = t.t1;
            x.fillRect(0, H - alto - M, W, alto + M);
        }
        x.fillStyle = img ? t.t2_t1 : t.sobre;
        var y = img ? H - alto - M + 34 : M;
        if (p.titulo) y += afiche(x, p.titulo, M, y, W - M * 2, img ? 110 : 620, img ? 1 : 4).alto + 60;
        if (p.texto) { if (img) x.fillStyle = t.papel; letra(x, img ? 40 : 62, 'normal', 550); parrafo(x, p.texto, M, y + (p.titulo ? 0 : 40), W - M * 2, img ? 52 : 82, img ? 3 : 9); }
        return x.canvas;
    }

    function recuadro(img, w, h) {   // la foto cubriendo el recuadro, sin deformarse
        var c = document.createElement('canvas'), r = Math.max(w / img.naturalWidth, h / img.naturalHeight);
        c.width = w;
        c.height = h;
        c.getContext('2d').drawImage(img, (w - img.naturalWidth * r) / 2, (h - img.naturalHeight * r) / 2, img.naturalWidth * r, img.naturalHeight * r);
        return c;
    }

    // Cada página de la revista, dibujada recién cuando la 3D la pide: de a una por cuadro.
    function pagina(d, p, i, fotos) {
        return function () {
            if (p.tipo === 'indice') return paginaIndice(d);
            if (p.tipo === 'foto') return paginaFoto(d, p, fotos[0]);
            if (p.tipo === 'grilla' && p.fichas.length) return paginaGrilla(d, p.fichas, fotos);
            return p.fichas[0] ? paginaProducto(d, p.fichas[0], fotos[0], i % 2 === 0) : hoja(null, d.tintas.t1).canvas;
        };
    }

    function cargar(url) {
        return new Promise(function (listo) {
            if (!url) { listo(null); return; }
            var img = new Image();
            img.onload = function () { troquel(img).then(function (corte) { listo({ img: img, corte: corte }); }); };
            img.onerror = function () { listo(null); };
            img.src = url;
        });
    }

    function puede3d() {
        var red = navigator.connection || {};
        if (quieto || red.saveData || /(^|-)2g$/.test(red.effectiveType || '')) return false;
        return 'WebGL2RenderingContext' in window;
    }

    function script(src) {
        return new Promise(function (listo, falla) {
            var s = document.createElement('script');
            s.src = src;
            s.onload = listo;
            s.onerror = falla;
            document.head.appendChild(s);
        });
    }

    // El panel prueba colores sin guardar: manda los tonos nuevos y la tapa se vuelve a imprimir.
    var tonosDePrueba = null, reimprimir = null;
    window.addEventListener('catalogo:tonos', function (e) {
        tonosDePrueba = e.detail;
        if (reimprimir) reimprimir();
    });

    var portada = document.getElementById('kcHero');
    var datosEl = document.getElementById('imRevista');
    var letrasListas = document.fonts ? Promise.all([document.fonts.load('900 40px Archivo', 'Aá$'), document.fonts.ready]) : Promise.resolve();

    letrasListas.then(function () {
        ajustarTodo();
        if (titulo && !quieto) titulo.classList.add('im-registro');
        if (!portada || !datosEl) return;
        var d = JSON.parse(datosEl.textContent);
        cargar(d.tapa && d.tapa.foto).then(function (img) {
            reimprimir = function () {
                if (tonosDePrueba) d.tintas = tonosDePrueba;
                return dibujarTapa(d, img);
            };
            var tapa = reimprimir();
            if (!portada.dataset.revista || !puede3d()) return;   // el negocio puede dejar la tapa quieta
            var seguir = function () {
                var urls = d.paginas.map(function (p) { return p.tipo === 'foto' ? [p.foto] : p.fichas.map(function (f) { return f.foto; }); });
                Promise.all([script(portada.dataset.three), script(portada.dataset.revista)].concat(urls.map(function (u) { return Promise.all(u.map(cargar)); }))).then(function (r) {
                    portada.dataset.hojas = d.paginas.length / 2;
                    return window.ImprentaRevista(portada, [function () { return tapa; }].concat(d.paginas.map(function (p, i) { return pagina(d, p, i, r[i + 2]); })), d.tintas, apilada.matches);
                }).catch(function (e) { portada.classList.remove('im-3d'); console.warn('Revista 3D no disponible:', e); });   // queda la tapa plana
            };
            if (document.readyState === 'complete') seguir(); else window.addEventListener('load', seguir, { once: true });
        });
    });

    var anchoPrevio = window.innerWidth, espera;
    window.addEventListener('resize', function () {
        if (window.innerWidth === anchoPrevio) return;   // la barra del navegador del celular cambia solo el alto
        anchoPrevio = window.innerWidth;
        clearTimeout(espera);
        espera = setTimeout(ajustarTodo, 120);
    });
    window.addEventListener('catalogo:respaldo', ajustarTodo);   // navegador viejo: recién ahora tiene el diseño puesto (respaldo.js)

    /* ── Láminas ──────────────────────────────────────────────────────── */
    // La letra une el recorte con su renglón: al pasar por uno se marca el otro.
    document.querySelectorAll('.im-lamina').forEach(function (lamina) {
        function marcar(e) {
            var el = e.type === 'pointerleave' ? null : e.target.closest('[data-ref]'), ref = el && el.dataset.ref;
            lamina.querySelectorAll('[data-ref]').forEach(function (x) { x.classList.toggle('im-mira', x.dataset.ref === ref); });
        }
        ['pointerover', 'pointerleave', 'focusin'].forEach(function (n) { lamina.addEventListener(n, marcar); });
        lamina.addEventListener('focusout', function () { marcar({ type: 'pointerleave' }); });
    });

    // Láminas o lista: se recuerda lo que eligió cada visitante. Una búsqueda o un orden abre siempre en lista.
    var botonesVista = document.querySelectorAll('[data-ver]');
    if (botonesVista.length) {
        var principal = document.querySelector('.im-hojas > .im-pliegos'), guardada = null;
        try { guardada = localStorage.getItem('im_vista'); } catch (e) { /* sin permiso para guardar: queda la de siempre */ }
        var verComo = function (vista) {
            principal.dataset.vista = vista;
            botonesVista.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.ver === vista)); });
        };
        verComo(principal.dataset.vista === 'laminas' && guardada === 'lista' ? 'lista' : principal.dataset.vista);
        botonesVista.forEach(function (b) {
            b.addEventListener('click', function () {
                verComo(b.dataset.ver);
                try { localStorage.setItem('im_vista', b.dataset.ver); } catch (e) { /* ídem */ }
            });
        });
    }

    /* ── Cabecera e índice ────────────────────────────────────────────── */
    var cabecera = document.getElementById('imCabecera'), barra = document.getElementById('imBarra');
    var yPrevio = window.scrollY;
    window.addEventListener('scroll', function () {
        var y = window.scrollY, baja = y > yPrevio + 4, sube = y < yPrevio - 4;
        if (!baja && !sube) return;
        yPrevio = y;
        var pegada = barra && barra.offsetHeight && barra.getBoundingClientRect().top <= cabecera.offsetHeight + 2;
        var esconde = baja && pegada && !cabecera.classList.contains('im-busca');
        cabecera.classList.toggle('im-esconde', esconde);
        if (barra) barra.classList.toggle('im-sube', esconde);
    }, { passive: true });
    cabecera.addEventListener('focusin', function () {
        cabecera.classList.remove('im-esconde');
        if (barra) barra.classList.remove('im-sube');
    });

    // El índice: columna fija en el catálogo de la computadora; en el resto, una hoja que se abre.
    var sumario = document.getElementById('imSumario'), abrirIndice = document.getElementById('imAbrirIndice');
    if (sumario && abrirIndice) {
        var conColumna = window.matchMedia('(min-width: 1100px)'), velo = document.createElement('div');
        velo.className = 'im-velo im-velo--indice';
        document.body.appendChild(velo);
        var indice = function (si, devolver) {
            sumario.classList.toggle('im-abierto', si);
            velo.classList.toggle('kc-abierto', si);
            abrirIndice.setAttribute('aria-expanded', String(si));
            document.documentElement.style.overflow = si ? 'hidden' : '';
            if (si) document.getElementById('imCerrarIndice').focus({ preventScroll: true });
            else if (devolver) abrirIndice.focus({ preventScroll: true });
        };
        var plegar = function () {
            sumario.classList.toggle('im-plegado', !(sumario.closest('.im-cuerpo') && conColumna.matches));
            indice(false);
        };
        plegar();
        conColumna.addEventListener('change', plegar);
        abrirIndice.addEventListener('click', function () { indice(true); });
        document.getElementById('imCerrarIndice').addEventListener('click', function () { indice(false, true); });
        velo.addEventListener('click', function () { indice(false, true); });
        sumario.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sumario.classList.contains('im-abierto')) indice(false, true); });
        sumario.addEventListener('focusout', function (e) { if (sumario.classList.contains('im-abierto') && e.relatedTarget && !sumario.contains(e.relatedTarget)) indice(false); });
        sumario.addEventListener('click', function (e) { if (e.target.closest('a')) indice(false); });   // un enlace a la misma página también la cierra
    }

    /* ── Fotos del negocio ──────────────────────────────────────────────────────── */
    document.querySelectorAll('[data-carrusel]').forEach(function (caja) {
        var pista = caja.querySelector('[data-pista]'), botones = caja.querySelectorAll('[data-mover]');
        function estado() {
            var sobra = pista.scrollWidth > pista.clientWidth + 8;
            botones.forEach(function (b) {
                b.hidden = !sobra;
                b.disabled = Number(b.dataset.mover) < 0 ? pista.scrollLeft < 8 : pista.scrollLeft + pista.clientWidth > pista.scrollWidth - 8;
                b.style.opacity = b.disabled ? 0.35 : '';
            });
        }
        botones.forEach(function (b) {
            b.addEventListener('click', function () {
                var paso = pista.children[0].getBoundingClientRect().width + 24;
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
        estado();
    });

    /* ── Ficha de producto ────────────────────────────────────────────── */
    document.querySelectorAll('[data-galeria]').forEach(function (hoja) {
        var pista = hoja.querySelector('[data-pista]'), minis = hoja.querySelectorAll('[data-foto]');
        if (!minis.length) return;
        function cual() { return Math.round(pista.scrollLeft / pista.clientWidth); }
        minis.forEach(function (b) {
            b.addEventListener('click', function () { pista.scrollTo({ left: Number(b.dataset.foto) * pista.clientWidth, behavior: quieto ? 'auto' : 'smooth' }); });
        });
        pista.addEventListener('scroll', function () {
            var n = cual();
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
    var form = document.getElementById('imBuscar'), campo = document.getElementById('imBuscarCampo');
    var lista = document.getElementById('imSugerencias'), lupa = document.getElementById('imLupa');
    var pedidoBusqueda = 0, demora;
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
            a.id = 'imSug' + i;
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
        var q = campo.value.trim(), turno = ++pedidoBusqueda;
        if (q.length < 2) { abrirLista(false); return; }
        demora = setTimeout(function () {
            fetch(form.dataset.sugerencias + '?q=' + encodeURIComponent(q)).then(function (r) { return r.json(); }).then(function (j) {
                if (turno === pedidoBusqueda) mostrar(j.resultados || []);
            }).catch(function () { abrirLista(false); });
        }, 180);
    });
    campo.addEventListener('keydown', function (e) {
        var ops = Array.prototype.slice.call(lista.children), i = ops.findIndex(function (o) { return o.getAttribute('aria-selected') === 'true'; });
        if (e.key === 'Escape') { abrirLista(false); cerrarLupa(); return; }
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
    function cerrarLupa() { cabecera.classList.remove('im-busca'); lupa.setAttribute('aria-expanded', 'false'); }
    lupa.addEventListener('click', function () {
        var si = cabecera.classList.toggle('im-busca');
        lupa.setAttribute('aria-expanded', String(si));
        if (si) campo.focus();
    });

    /* ── Talón ────────────────────────────────────────────────────────── */
    var talon = document.getElementById('imTalon'), linea = document.getElementById('imTalonLinea');
    var badge = document.getElementById('kcCarritoBadge');
    function actualizarTalon() {
        var n = badge.hidden ? 0 : Number(badge.textContent) || 0;
        talon.hidden = n === 0;
        document.getElementById('imTalonCuenta').textContent = n + (n === 1 ? ' producto' : ' productos');
        var filaTotal = document.getElementById('kcDrawerTotalRow');
        document.getElementById('imTalonTotal').textContent = document.getElementById(filaTotal.hidden ? 'kcDrawerSubtotal' : 'kcDrawerTotal').textContent;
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
        document.querySelectorAll('.im-falta').forEach(function (el) {
            if (el.textContent === texto && el.hidden === !texto) return;   // está dentro de lo que se observa: sin esto se llama solo, sin fin
            el.textContent = texto;
            el.hidden = !texto;
        });
    }
    new MutationObserver(actualizarTalon).observe(badge, { childList: true, attributes: true, characterData: true });
    new MutationObserver(actualizarTalon).observe(document.getElementById('kcDrawerFootCarrito'), { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    document.getElementById('imTalonVer').addEventListener('click', function () { document.getElementById('kcBtnCarrito').click(); });
    document.addEventListener('click', function (e) {
        var b = e.target.closest('[data-carrito-agregar]');
        if (!b) return;
        linea.textContent = 'Agregado: ' + b.dataset.nombre + (b.dataset.varianteLabel ? ' (' + b.dataset.varianteLabel + ')' : '');
        linea.classList.remove('im-imprime');
        void linea.offsetWidth;
        linea.classList.add('im-imprime');
    });
})();
