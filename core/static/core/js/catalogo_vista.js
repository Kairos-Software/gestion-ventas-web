/* La vista previa de "Catálogo online": el catálogo de verdad, con lo que se
   está editando, en un marco que mide lo mismo que un celular, una tablet o
   una computadora y se achica para entrar en el panel.

   Cada cambio arma la página nueva por detrás y recién la muestra cuando está
   lista, en el mismo lugar donde se estaba mirando: no parpadea ni salta. */
(function () {
    'use strict';

    const EQUIPOS = { celular: [390, 780], tablet: [820, 1100], computadora: [1280, 800] };
    const ESPERA_3D = 2500;      // si el 3D no arrancó en este tiempo, se muestra igual

    const FALLAS = {
        pagina:  'No se pudo abrir la vista previa. Tu catálogo publicado no cambió.',
        diseno:  'El servidor todavía no tiene todos los archivos del diseño. Suele pasar un momento después de actualizar el sistema.',
    };

    /* opts: caja (donde va el marco), paginas {home, producto, tienda} (direcciones), plantilla() (la elegida),
       alMostrar(doc), alLeer(doc) (lo que está saliendo, aunque la vista previa esté cerrada), alCambiarPagina(cual), alFallar(mensaje o null), alSalir() (tocaron un enlace que sale del catálogo) */
    window.VistaCatalogo = function (opts) {
        const caja = opts.caja;
        let visible = null, proximo = null, equipo = 'computadora', pendiente = null, reintentos = 0;

        const direccion = url => new URL(url, window.location.href);
        const rutaProductos = direccion(opts.paginas.producto).pathname.replace(/\d+\/$/, '');
        function cualPagina(url) {
            if (url.origin !== window.location.origin) return '';
            if (url.pathname === direccion(opts.paginas.home).pathname) return 'home';
            if (url.pathname === direccion(opts.paginas.tienda).pathname) return 'tienda';
            return url.pathname.startsWith(rutaProductos) ? 'producto' : '';
        }
        function conBorrador(url) {
            url.searchParams.set('borrador', '1');
            url.searchParams.set('preview_plantilla', opts.plantilla());
            return url;
        }

        // ── Tamaño ──
        function acomodar(marco) {
            const borde = equipo === 'computadora' ? 0 : 24;      // lugar para el contorno del aparato
            const w = caja.clientWidth - borde, h = caja.clientHeight - borde;
            if (!marco || w <= 0 || h <= 0) return;
            let [ancho, alto] = EQUIPOS[equipo];
            let escala = Math.min(1, w / ancho, equipo === 'computadora' ? 1 : h / alto);
            if (equipo === 'computadora') {
                ancho = Math.max(ancho, w);          // en grande, la computadora ocupa toda la pantalla
                alto = Math.max(640, h / escala);
            }
            Object.assign(marco.style, {
                width: ancho + 'px', height: alto + 'px', transform: `scale(${escala})`,
                left: (w + borde - ancho * escala) / 2 + 'px', top: Math.max(0, (h + borde - alto * escala) / 2) + 'px',
            });
        }
        new ResizeObserver(function () {
            if (pendiente && caja.clientWidth) { const p = pendiente; pendiente = null; cargar(p); return; }
            acomodar(visible); acomodar(proximo);
        }).observe(caja);

        /* En el celular la vista previa está cerrada mientras se edita: no se dibuja, pero
           los armadores igual necesitan saber qué está saliendo. */
        let lectura = 0;
        async function leerCerrada() {
            const esta = ++lectura;
            try {
                const texto = await (await fetch(conBorrador(direccion(opts.paginas.home)))).text();
                if (esta === lectura) opts.alLeer(new DOMParser().parseFromString(texto, 'text/html'));
            } catch (e) { /* sin conexión: se verá al abrirla */ }
        }

        // ── Cargar por detrás y cambiar ──
        function cargar(url) {
            if (proximo) { proximo.remove(); proximo = null; }
            if (!caja.clientWidth) { pendiente = url; leerCerrada(); return; }      // cerrada: se arma al abrirla
            const marco = proximo = document.createElement('iframe');
            marco.className = 'co-marco';
            marco.title = 'Vista previa del catálogo';
            marco.addEventListener('load', function () { cargado(marco); });
            marco.src = conBorrador(direccion(url)).href;
            acomodar(marco);
            caja.setAttribute('aria-busy', 'true');
            caja.appendChild(marco);
        }

        function falla(doc) {
            if (!doc || !doc.body || !doc.defaultView.KC_URLS) return 'pagina';
            const hojas = [...doc.querySelectorAll('link[rel="stylesheet"]')].filter(l => new URL(l.href).origin === window.location.origin);
            return hojas.some(l => !l.sheet || !l.sheet.cssRules.length) ? 'diseno' : '';      // un archivo que no llegó deja la hoja vacía
        }

        async function cargado(marco) {
            if (marco !== proximo && marco !== visible) return;
            let doc = null;
            try { doc = marco.contentDocument; } catch (e) { /* página ajena: se trata como que no abrió */ }
            const problema = falla(doc);
            if (problema) {
                if (marco === proximo) { marco.remove(); proximo = null; }
                caja.removeAttribute('aria-busy');
                // Un corte de un instante se arregla solo; si sigue, se avisa.
                if (reintentos++ < 1) { setTimeout(recargar, 1200); return; }
                opts.alFallar(FALLAS[problema]);
                return;
            }
            const url = new URL(doc.location.href);
            if (!url.searchParams.has('borrador')) { doc.location.replace(conBorrador(url).href); return; }
            reintentos = 0;
            preparar(doc);
            await lista(doc);
            if (marco === proximo) {
                if (visible) {
                    const antes = donde(visible);
                    if (antes && antes.pathname === url.pathname) marco.contentWindow.scrollTo({ top: visible.contentWindow.scrollY, behavior: 'instant' });
                    visible.remove();      // y con él, su 3D
                }
                visible = marco;
                proximo = null;
                marco.id = 'catalogoPreviewFrame';
                marco.classList.add('co-marco--listo');
                caja.removeAttribute('aria-busy');
            }
            if (marco !== visible) return;
            opts.alFallar(null);
            opts.alCambiarPagina(cualPagina(url));
            opts.alLeer(doc);
            opts.alMostrar(doc);
        }

        /* Todo lo de adentro se puede tocar, pero sin salir de la vista previa. */
        function preparar(doc) {
            if (equipo !== 'computadora') {
                const estilo = doc.createElement('style');       // un teléfono no tiene barra de desplazamiento
                estilo.textContent = 'html{scrollbar-width:none}html::-webkit-scrollbar{display:none}';
                doc.head.appendChild(estilo);
            }
            doc.querySelectorAll('form').forEach(function (f) {
                if (f.method !== 'get') return;
                for (const [nombre, valor] of [['borrador', '1'], ['preview_plantilla', opts.plantilla()]]) {
                    if (f.querySelector(`[name="${nombre}"]`)) continue;
                    const campo = doc.createElement('input');
                    Object.assign(campo, { type: 'hidden', name: nombre, value: valor });
                    f.appendChild(campo);
                }
            });
            doc.addEventListener('click', function (e) {
                const a = e.target.closest('a[href]');
                if (!a || a.target === '_blank') return;
                const url = new URL(a.href, doc.baseURI);
                if (cualPagina(url)) {
                    if (!url.searchParams.has('borrador')) a.href = conBorrador(url).href;
                    return;
                }
                e.preventDefault();
                e.stopImmediatePropagation();
                opts.alSalir();
            }, true);
        }

        /* La mesa y la revista tardan un instante en dibujarse: se espera para no mostrar la versión plana un segundo. */
        function lista(doc) {
            const raiz = doc.documentElement, revista = doc.querySelector('#kcHero[data-revista]');
            const falta = () => (raiz.classList.contains('rd-tres') && !raiz.classList.contains('rd-luz')) || (revista && !revista.classList.contains('im-3d'));
            return new Promise(function (seguir) {
                const limite = performance.now() + ESPERA_3D;
                (function mirar() {
                    if (!doc.defaultView || !falta() || performance.now() > limite) { seguir(); return; }
                    setTimeout(mirar, 60);
                })();
            });
        }

        function donde(marco) {
            try { return new URL(marco.contentWindow.location.href); } catch (e) { return null; }     // quedó en una página que no abrió
        }
        function recargar() {
            const url = visible && donde(visible);
            cargar(url && cualPagina(url) ? url.href : opts.paginas.home);
        }

        return {
            recargar: recargar,
            ir: function (cual) { cargar(opts.paginas[cual]); },
            reintentar: function () { reintentos = 0; recargar(); },
            equipo: function (cual) {
                const cambiaTipo = (cual === 'computadora') !== (equipo === 'computadora');
                equipo = cual;
                caja.dataset.equipo = cual;
                acomodar(visible); acomodar(proximo);
                if (cambiaTipo && visible) recargar();      // el catálogo decide varias cosas al abrir, según el tamaño
            },
            /* Lleva la vista previa a la parte que se está editando. */
            mostrar: function (selector, avance) {      // avance: cuánto del recorrido de la portada (0 a 1)
                const doc = visible && visible.contentDocument, parte = doc && doc.querySelector(selector);
                if (!parte) return;
                const ventana = doc.defaultView, lugar = parte.getBoundingClientRect(), arriba = lugar.top + ventana.scrollY;
                if (avance !== undefined) { ventana.scrollTo({ top: arriba + Math.max(0, lugar.height - ventana.innerHeight) * avance, behavior: 'smooth' }); return; }
                if (lugar.top > -8 && lugar.top < ventana.innerHeight * 0.5) return;
                ventana.scrollTo({ top: arriba - 80, behavior: 'smooth' });
            },
            documento: () => visible && visible.contentDocument,
        };
    };
})();
