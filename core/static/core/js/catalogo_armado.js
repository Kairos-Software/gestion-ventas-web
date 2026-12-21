/* Los armadores de "Catálogo online": el plato de Ronda, la revista de
   Imprenta y el estuche de Estuche. Se toca un lugar del plato, una hoja de la
   revista o un hueco del estuche y se elige qué va ahí. Lo que no se toca se arma solo, y acá se muestra lo que de verdad
   está saliendo: se lee de la vista previa.

   Los campos sueltos (texto del borde, material, títulos de cada parte) están
   en la plantilla con data-armado="plato.borde": los une conectarCampos(). */
(function () {
    'use strict';

    /* opts: datos (para_el_editor), productos, subirFoto(archivo) → {foto, imagen_url} o {error},
       alCambiar(), mostrar(selector, avance) */
    window.ArmadoCatalogo = function (opts) {
        const datos = opts.datos, productos = new Map(opts.productos.map(p => [p.id, p]));
        const estado = { plato: datos.plato, revista: datos.revista, atrio: datos.atrio, estuche: datos.estuche }, fotos = datos.fotos;
        const TODAS = datos.automaticas;

        function crear(que, props, ...hijos) {
            const el = document.createElement(que);
            for (const [k, v] of Object.entries(props || {})) {
                if (v === false || v == null) continue;
                if (k === 'click') el.addEventListener('click', v);
                else if (k === 'texto') el.textContent = v;
                else if (k === 'dibujo') el.innerHTML = v;          // solo los SVG de este archivo
                else el.setAttribute(k, v === true ? '' : v);
            }
            hijos.flat().forEach(h => h && el.append(h));
            return el;
        }
        const trazo = d => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
        const ICONO = {
            antes: trazo('<path d="M19 12H5m6-6-6 6 6 6"/>'), despues: trazo('<path d="M5 12h14m-6-6 6 6-6 6"/>'),
            mas: trazo('<path d="M12 5v14M5 12h14"/>'), solo: trazo('<path d="M12 3v4m0 10v4m9-9h-4M7 12H3m14.5-5.5-2.6 2.6M9.1 14.9l-2.6 2.6m11 0-2.6-2.6M9.1 9.1 6.5 6.5"/>'),
            foto: trazo('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 17 5-5 4 4 3-3 4 4"/><circle cx="15.5" cy="9.5" r="1.25"/>'),
        };
        const imagen = url => url ? crear('img', { src: url, alt: '', loading: 'lazy', decoding: 'async' }) : crear('span', { class: 'co-sin-foto', texto: 'Sin foto' });
        const boton = (texto, click, mas) => crear('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', texto: texto, click: click, ...mas });
        const icono = (cual, nombre, click, mas) => crear('button', { type: 'button', class: 'co-boton-icono', dibujo: ICONO[cual], 'aria-label': nombre, title: nombre, click: click, ...mas });

        /* Vuelve a dibujar sin que quien usa el teclado o está escribiendo pierda el lugar. */
        function redibujar(caja, hijos) {
            const estaba = caja.contains(document.activeElement) && document.activeElement, foco = estaba && estaba.dataset.foco;
            caja.replaceChildren(...hijos);
            const ahora = foco && (caja.querySelector(`[data-foco="${foco}"]`) || caja.querySelector('button'));
            if (!ahora) return;
            ahora.focus({ preventScroll: true });
            if (ahora.setSelectionRange && estaba.setSelectionRange) ahora.setSelectionRange(estaba.selectionStart, estaba.selectionEnd);
        }
        function cambio(selector, avance) {
            pintar();
            opts.alCambiar();
            if (selector) opts.mostrar(selector, avance);
        }

        // ── Elegir un producto (o una foto propia) ──
        const ventana = document.getElementById('elegirProductoModal'), modal = window.bootstrap.Modal.getOrCreateInstance(ventana);
        const buscar = document.getElementById('elegirProductoBuscar'), lista = document.getElementById('elegirProductoLista');
        const archivo = document.getElementById('elegirProductoArchivo');
        const simple = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        let pedido = null;

        /* que: titulo, actual (id), automatico (se puede dejar en automático), foto (se puede subir una), conFoto (solo los que tienen).
           Devuelve {producto}, {foto} o null si se cerró sin elegir. */
        function elegir(que) {
            document.getElementById('elegirProductoTitulo').textContent = que.titulo;
            buscar.value = '';
            return new Promise(function (listo) {
                pedido = { que: que, listo: listo };
                listar();
                modal.show();
            });
        }
        function responder(valor) {
            const p = pedido;
            pedido = null;
            modal.hide();
            if (p) p.listo(valor);
        }
        function listar() {
            const palabras = simple(buscar.value).split(/\s+/).filter(Boolean), que = pedido.que;
            const halladas = opts.productos.filter(p => palabras.every(t => simple(p.nombre).includes(t)));
            const opcion = (foto, nombre, dato, click, mas) => crear('button', { type: 'button', class: 'co-elegible', click: click, ...mas },
                crear('span', { class: 'co-mini' }, foto), crear('span', { class: 'co-elegible-texto' }, crear('b', { texto: nombre }), dato && crear('small', { texto: dato })));
            const extra = palabras.length ? [] : [
                que.automatico && opcion(crear('span', { class: 'co-mini-icono', dibujo: ICONO.solo }), 'Automático', 'Uno de tus destacados u ofertas', () => responder({ producto: null }), { 'aria-current': !que.actual && 'true' }),
                que.foto && opcion(crear('span', { class: 'co-mini-icono', dibujo: ICONO.foto }), 'Subir una foto propia', 'Para algo que no está entre tus productos', () => archivo.click()),
            ];
            lista.replaceChildren(...[
                ...extra,
                ...halladas.slice(0, 60).map(function (p) {
                    const falta = que.conFoto && !p.foto;
                    return opcion(imagen(p.foto), p.nombre, [p.combo && 'Combo', falta ? 'Cargale una foto al producto para poder usarlo' : p.precio].filter(Boolean).join(' · '),
                        () => responder({ producto: p.id }), { disabled: falta, 'aria-current': p.id === que.actual && 'true' });
                }),
                halladas.length > 60 && crear('p', { class: 'co-elegir-nota', texto: `Hay ${halladas.length - 60} más: escribí parte del nombre para encontrarlos.` }),
                !halladas.length && crear('p', { class: 'co-elegir-nota', texto: opts.productos.length ? 'Ningún producto se llama así.' : 'Todavía no publicaste productos en el catálogo.' }),
            ].filter(Boolean));
        }
        buscar.addEventListener('input', listar);
        buscar.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); if (buscar.value.trim()) lista.querySelector('.co-elegible:not(:disabled)')?.click(); }
        });
        ventana.addEventListener('shown.bs.modal', () => buscar.focus());
        ventana.addEventListener('hidden.bs.modal', function () { if (pedido) { pedido.listo(null); pedido = null; } });

        async function subir(entrada) {
            const elegido = entrada.files[0];
            entrada.value = '';
            if (!elegido) return null;
            const r = await opts.subirFoto(elegido);
            if (r.error) { window.KaiToast.show(r.error, 'danger'); return null; }
            fotos[r.foto] = r.imagen_url;
            return r.foto;
        }
        archivo.addEventListener('change', async function () {
            const de = pedido;
            lista.setAttribute('aria-busy', 'true');
            const foto = await subir(archivo);
            lista.removeAttribute('aria-busy');
            if (foto && pedido === de) responder({ foto: foto });
        });
        function pedirFoto(caja, alSubir) {
            const entrada = crear('input', { type: 'file', accept: '.jpg,.jpeg,.png,.webp' });
            entrada.addEventListener('change', async function () {
                caja.setAttribute('aria-busy', 'true');
                const foto = await subir(entrada);
                caja.removeAttribute('aria-busy');
                if (foto) alSubir(foto);
            });
            entrada.click();
        }

        // ── El plato ──
        const cajaPlato = document.getElementById('coPlato'), PLATO = '#kcHero';
        let enVista = [], lugar = 0, aMano = estado.plato.piezas.length > 0;

        const fotoPieza = p => fotos[p.foto] || productos.get(p.producto)?.foto || '';
        const nombrePieza = p => productos.get(p.producto)?.nombre || 'Foto propia';

        async function llenar(i) {
            const piezas = estado.plato.piezas, antes = piezas[i];
            const r = await elegir({ titulo: antes ? 'Cambiar lo que va en este lugar' : 'Sumar al plato', actual: antes?.producto, foto: true, conFoto: true });
            if (!r) return;
            piezas[i] = r.foto ? { producto: null, foto: r.foto } : { producto: r.producto, foto: '' };
            lugar = i;
            cambio(PLATO, 0);
        }
        function mover(i, j) {
            const piezas = estado.plato.piezas;
            [piezas[i], piezas[j]] = [piezas[j], piezas[i]];
            lugar = j;
            cambio(PLATO, 0);
        }

        function pintarPlato() {
            const piezas = aMano ? estado.plato.piezas : enVista, n = piezas.length, puestos = aMano && n < datos.maxPiezas ? n + 1 : n;
            lugar = Math.max(0, Math.min(lugar, n - 1));
            document.getElementById('coPlatoAuto').hidden = aMano;
            const elegirModo = (texto, si) => crear('button', { type: 'button', 'aria-pressed': String(aMano === si), 'data-foco': 'modo' + si, texto: texto, click: function () {
                if (aMano === si) return;
                aMano = si;
                // Elegir a mano arranca con lo que ya se está viendo, para cambiar solo lo que haga falta.
                estado.plato.piezas = si ? enVista.filter(p => productos.has(p.producto)).map(p => ({ producto: p.producto, foto: '' })) : [];
                lugar = 0;
                cambio(PLATO, 0);
            } });
            const redondo = crear('div', { class: 'co-plato', 'data-material': estado.plato.material }, crear('span', { class: 'co-plato-cara' }));
            for (let i = 0; i < puestos; i++) {
                const p = piezas[i], g = i / puestos * Math.PI * 2;
                const donde = `left:${50 + Math.sin(g) * 33}%;top:${50 + Math.cos(g) * 33}%`;
                if (!p) redondo.append(crear('button', { type: 'button', class: 'co-lugar co-lugar--vacio', style: donde, dibujo: ICONO.mas, 'aria-label': 'Sumar al plato', title: 'Sumar al plato', 'data-foco': 'lugar' + i, click: () => llenar(i) }));
                else redondo.append(crear(aMano ? 'button' : 'span', {
                    type: aMano && 'button', class: 'co-lugar', style: donde, title: nombrePieza(p), 'data-foco': 'lugar' + i,
                    'aria-label': aMano && `${nombrePieza(p)}${i ? '' : ', va adelante'}`, 'aria-pressed': aMano && String(i === lugar),
                    click: aMano && function () { lugar = i; pintarPlato(); },
                }, imagen(p.vista || fotoPieza(p))));
            }
            if (n) redondo.append(crear('span', { class: 'co-plato-frente', texto: 'Adelante' }));

            const p = aMano && piezas[lugar], detalle = p && crear('div', { class: 'co-detalle' },
                crear('div', { class: 'co-ficha' }, crear('span', { class: 'co-mini' }, imagen(fotoPieza(p))),
                    crear('div', { class: 'co-elegible-texto' }, crear('b', { texto: nombrePieza(p) }),
                        crear('small', { texto: p.producto ? [productos.get(p.producto)?.precio, p.foto && 'con foto propia'].filter(Boolean).join(' · ') || 'Sin precio' : 'Sin producto: se ve sola, sin precio ni botón' }))),
                crear('div', { class: 'co-botones' },
                    boton('Cambiar', () => llenar(lugar), { 'data-foco': 'cambiar' }),
                    p.producto && (p.foto
                        ? boton('Volver a la foto del producto', () => { p.foto = ''; cambio(PLATO, 0); }, { 'data-foco': 'foto' })
                        : boton('Usar otra foto', () => pedirFoto(cajaPlato, foto => { p.foto = foto; cambio(PLATO, 0); }), { 'data-foco': 'foto' })),
                    n > 1 && icono('antes', 'Correr a la izquierda', () => mover(lugar, (lugar + n - 1) % n), { 'data-foco': 'izq' }),
                    n > 1 && icono('despues', 'Correr a la derecha', () => mover(lugar, (lugar + 1) % n), { 'data-foco': 'der' }),
                    lugar > 0 && boton('Poner adelante', () => { piezas.unshift(...piezas.splice(lugar, 1)); lugar = 0; cambio(PLATO, 0); }, { 'data-foco': 'frente' }),
                    crear('button', { type: 'button', class: 'btn btn-sm btn-outline-danger', texto: 'Sacar', 'data-foco': 'sacar', click: () => { piezas.splice(lugar, 1); cambio(PLATO, 0); } })));
            redibujar(cajaPlato, [
                crear('div', { class: 'co-dos', role: 'group', 'aria-label': 'Quién elige lo que va en el plato' }, elegirModo('Se arma solo', false), elegirModo('Elijo yo', true)),
                crear('p', { class: 'co-ayuda', texto: !aMano ? 'Ofertas y destacados con foto, siempre al día.' : n ? `Tocá un lugar para cambiarlo. Entran hasta ${datos.maxPiezas}.` : 'Tocá el + para poner lo primero. Mientras esté vacío, el plato se arma solo.' }),
                redondo, detalle,
            ].filter(Boolean));
        }

        // ── El estuche: los huecos se muestran como en la caja de verdad, según cuántos son ──
        const cajaEstuche = document.getElementById('coEstuche'), panelEstuche = document.getElementById('coEstuchePanel');
        let enVistaEstuche = [], hueco = 0, aManoEstuche = estado.estuche.piezas.length > 0;

        async function llenarHueco(i) {
            const piezas = estado.estuche.piezas, antes = piezas[i];
            const r = await elegir({ titulo: antes ? 'Cambiar lo que va en este hueco' : 'Sumar al estuche', actual: antes?.producto, foto: true, conFoto: true });
            if (!r) return;
            piezas[i] = r.foto ? { producto: null, foto: r.foto } : { producto: r.producto, foto: '' };
            hueco = i;
            cambio(PLATO, 0);
        }
        function pintarEstuche() {
            const piezas = aManoEstuche ? estado.estuche.piezas : enVistaEstuche, n = piezas.length, puestos = aManoEstuche && n < datos.maxEstuche ? n + 1 : n;
            hueco = Math.max(0, Math.min(hueco, n - 1));
            const modo = (texto, si) => crear('button', { type: 'button', 'aria-pressed': String(aManoEstuche === si), 'data-foco': 'modo' + si, texto: texto, click: function () {
                if (aManoEstuche === si) return;
                aManoEstuche = si;
                estado.estuche.piezas = si ? enVistaEstuche.filter(p => productos.has(p.producto)).map(p => ({ producto: p.producto, foto: '' })) : [];
                hueco = 0;
                cambio(PLATO, 0);
            } });
            const caja = crear('div', { class: 'co-estuche', 'data-piezas': String(Math.max(1, puestos)) });
            for (let i = 0; i < puestos; i++) {
                const p = piezas[i];
                if (!p) caja.append(crear('button', { type: 'button', class: 'co-hueco-estuche co-hueco-estuche--vacio', dibujo: ICONO.mas, 'aria-label': 'Sumar al estuche', title: 'Sumar al estuche', 'data-foco': 'hueco' + i, click: () => llenarHueco(i) }));
                else caja.append(crear(aManoEstuche ? 'button' : 'span', {
                    type: aManoEstuche && 'button', class: 'co-hueco-estuche', title: nombrePieza(p), 'data-foco': 'hueco' + i,
                    'aria-label': aManoEstuche && `${nombrePieza(p)}, hueco ${i + 1}`, 'aria-pressed': aManoEstuche && String(i === hueco),
                    click: aManoEstuche && function () { hueco = i; pintarEstuche(); },
                }, imagen(p.vista || fotoPieza(p))));
            }
            const mover = j => { [piezas[hueco], piezas[j]] = [piezas[j], piezas[hueco]]; hueco = j; cambio(PLATO, 0); };
            const p = aManoEstuche && piezas[hueco], detalle = p && crear('div', { class: 'co-detalle' },
                crear('div', { class: 'co-ficha' }, crear('span', { class: 'co-mini' }, imagen(fotoPieza(p))),
                    crear('div', { class: 'co-elegible-texto' }, crear('b', { texto: nombrePieza(p) }),
                        crear('small', { texto: p.producto ? [productos.get(p.producto)?.precio, p.foto && 'con foto propia'].filter(Boolean).join(' · ') || 'Sin precio' : 'Sin producto: se ve sola, sin precio' }))),
                crear('div', { class: 'co-botones' },
                    boton('Cambiar', () => llenarHueco(hueco), { 'data-foco': 'cambiar' }),
                    p.producto && (p.foto
                        ? boton('Volver a la foto del producto', () => { p.foto = ''; cambio(PLATO, 0); }, { 'data-foco': 'foto' })
                        : boton('Usar otra foto', () => pedirFoto(cajaEstuche, foto => { p.foto = foto; cambio(PLATO, 0); }), { 'data-foco': 'foto' })),
                    n > 1 && icono('antes', 'Pasar a un hueco antes', () => mover((hueco + n - 1) % n), { 'data-foco': 'izq' }),
                    n > 1 && icono('despues', 'Pasar a un hueco después', () => mover((hueco + 1) % n), { 'data-foco': 'der' }),
                    crear('button', { type: 'button', class: 'btn btn-sm btn-outline-danger', texto: 'Sacar', 'data-foco': 'sacar', click: () => { piezas.splice(hueco, 1); cambio(PLATO, 0); } })));
            redibujar(cajaEstuche, [
                crear('div', { class: 'co-dos', role: 'group', 'aria-label': 'Quién elige lo que va en el estuche' }, modo('Se arma solo', false), modo('Elijo yo', true)),
                crear('p', { class: 'co-ayuda', texto: !aManoEstuche ? 'Ofertas y destacados con foto, siempre al día.' : n ? `Tocá un hueco para cambiarlo. Entran hasta ${datos.maxEstuche}; la caja se acomoda a cuántos pongas.` : 'Tocá el + para poner lo primero. Mientras esté vacío, el estuche se arma solo.' }),
                caja, detalle,
            ].filter(Boolean));
        }

        // ── La revista ──
        const tira = document.getElementById('coRevista'), cajaHoja = document.getElementById('coHoja'), cajaTapa = document.getElementById('coTapa');
        const NOMBRES = Object.fromEntries(datos.tipos);
        let hoja = 0, impresa = null;       // hoja 0 = la tapa

        const nueva = i => ({ tipo: TODAS[i], producto: null, productos: [], foto: '', titulo: '', texto: '' });
        function completar() {
            const ps = estado.revista.paginas, total = ps.length > 4 ? 6 : 4;
            while (ps.length < total) ps.push(nueva(ps.length));
        }
        /* En qué punto del recorrido de la portada quedan a la vista esas dos páginas (ver imprenta-revista.js). */
        function avanceDe(i) {
            if (!i) return 0;
            const pliegos = estado.revista.paginas.length / 2, este = Math.ceil(i / 2) - 1, dura = 0.89 / (1 + 0.67 * (pliegos - 1));
            return este === pliegos - 1 ? 1 : 0.03 + (este + 1) * 0.67 * dura + 0.155 * dura;
        }
        function verHoja(i) { hoja = i; pintarRevista(); opts.mostrar(PLATO, avanceDe(i)); }
        const cambioHoja = () => cambio(PLATO, avanceDe(hoja));

        /* Lo que hay impreso en esa hoja: lo elegido y, en lo automático, lo que salió en la vista previa. */
        function impresoEn(i) {
            const p = estado.revista.paginas[i], salio = impresa && impresa.paginas[i], igual = salio && salio.tipo === p.tipo;
            const pone = id => productos.get(id) && { foto: productos.get(id).foto, nombre: productos.get(id).nombre };
            if (p.tipo === 'producto') return [pone(p.producto) || (igual && salio.fichas[0]) || null];
            if (p.tipo === 'grilla') return Array.from({ length: datos.maxGrilla }, (_, k) => pone(p.productos[k]) || (igual && salio.fichas[k]) || null);
            return [];
        }
        function dibujoDe(i) {
            if (!i) return crear('span', { class: 'co-hoja-cara co-hoja-cara--tapa' }, impresa?.tapa?.foto && imagen(impresa.tapa.foto), crear('b', { texto: estado.revista.titulo || impresa?.nombre || 'Tapa' }));
            const p = estado.revista.paginas[i - 1];
            const cara = crear('span', { class: 'co-hoja-cara co-hoja-cara--' + p.tipo });
            if (p.tipo === 'indice') cara.append(...Array.from({ length: 5 }, () => crear('i')));
            else if (p.tipo === 'foto') cara.append(fotos[p.foto] ? imagen(fotos[p.foto]) : crear('span', { class: 'co-mini-icono', dibujo: ICONO.foto }), crear('i'), crear('i'));
            else cara.append(...impresoEn(i - 1).map(f => f && f.foto ? imagen(f.foto) : crear('span', { class: 'co-hueco' })));
            return cara;
        }

        function pintarRevista(soloTira) {
            const ps = estado.revista.paginas;
            hoja = Math.min(hoja, ps.length);
            const tapita = i => crear('button', { type: 'button', class: 'co-hoja', 'aria-pressed': String(i === hoja), 'data-foco': 'hoja' + i,
                'aria-label': i ? `Página ${i}: ${NOMBRES[ps[i - 1].tipo].toLowerCase()}` : 'Tapa', click: () => verHoja(i) }, dibujoDe(i), crear('small', { texto: i ? i : 'Tapa' }));
            const pliegos = [crear('div', { class: 'co-pliego' }, tapita(0))];
            for (let i = 1; i < ps.length; i += 2) pliegos.push(crear('div', { class: 'co-pliego' }, tapita(i), tapita(i + 1)));
            redibujar(tira, [
                crear('div', { class: 'co-tira' }, pliegos),
                ps.length < 6
                    ? boton('Agregar 2 páginas', () => { ps.push(nueva(4), nueva(5)); hoja = 5; cambioHoja(); }, { 'data-foco': 'paginas' })
                    : boton('Sacar las 2 últimas páginas', () => { ps.splice(4); hoja = Math.min(hoja, 4); cambioHoja(); }, { 'data-foco': 'paginas' }),
            ]);
            cajaTapa.hidden = hoja !== 0;
            cajaHoja.hidden = hoja === 0;
            if (hoja && !soloTira) pintarHoja(hoja - 1);
        }

        function pintarHoja(i) {
            const ps = estado.revista.paginas, p = ps[i];
            const correr = j => { [ps[i], ps[j]] = [ps[j], ps[i]]; hoja = j + 1; cambioHoja(); };
            const ficha = (id, salio, que, alElegir, foco) => crear('div', { class: 'co-ficha' },
                crear('span', { class: 'co-mini' }, imagen(id ? productos.get(id)?.foto : salio?.foto)),
                crear('div', { class: 'co-elegible-texto' }, crear('b', { texto: id ? productos.get(id)?.nombre || 'Ya no está publicado' : 'Automático' }),
                    crear('small', { texto: id ? productos.get(id)?.precio || '' : salio?.nombre ? 'Ahora sale ' + salio.nombre : 'Un destacado u oferta' })),
                boton(id ? 'Cambiar' : 'Elegir', async function () {
                    const r = await elegir({ titulo: que, actual: id, automatico: true });
                    if (r) { alElegir(r.producto); cambioHoja(); }
                }, { 'data-foco': foco }));
            const campo = (clave, rotulo, largo, varias) => {
                const entrada = crear(varias ? 'textarea' : 'input', { class: 'form-control', id: 'coHoja-' + clave, 'data-foco': clave, maxlength: largo, rows: varias && 3 });
                entrada.value = p[clave];
                entrada.addEventListener('input', function () { p[clave] = entrada.value; opts.alCambiar(); opts.mostrar(PLATO, avanceDe(hoja)); });
                return crear('div', { class: 'co-campo-corto' }, crear('label', { class: 'config-row-label', for: 'coHoja-' + clave, texto: rotulo }), entrada);
            };
            const partes = {
                producto: () => [ficha(p.producto, impresoEn(i)[0], 'Producto de esta página', id => { p.producto = id; }, 'ficha')],
                grilla: () => impresoEn(i).map((salio, k) => ficha(p.productos[k], salio, 'Producto de esta página', function (id) {
                    if (id) p.productos[Math.min(k, p.productos.length)] = id; else p.productos.splice(k, 1);
                }, 'ficha' + k)),
                indice: () => [crear('p', { class: 'co-ayuda', texto: 'Se arma sola con los nombres de tus categorías.' })],
                foto: () => [
                    crear('div', { class: 'co-ficha' }, crear('span', { class: 'co-mini co-mini--grande' }, imagen(fotos[p.foto])),
                        crear('div', { class: 'co-botones' },
                            boton(p.foto ? 'Cambiar la foto' : 'Subir la foto', () => pedirFoto(cajaHoja, foto => { p.foto = foto; cambioHoja(); }), { 'data-foco': 'foto' }),
                            p.foto && crear('button', { type: 'button', class: 'btn btn-sm btn-outline-danger', texto: 'Quitar', 'data-foco': 'quitar', click: () => { p.foto = ''; cambioHoja(); } }))),
                    campo('titulo', 'Título', 40), campo('texto', 'Texto', 160, true),
                ],
            };
            redibujar(cajaHoja, [
                crear('div', { class: 'co-hoja-titulo' }, crear('b', { texto: `Página ${i + 1}` }), crear('span', { class: 'co-botones' },
                    icono('antes', 'Pasar una página antes', () => correr(i - 1), { disabled: i === 0, 'data-foco': 'izq' }),
                    icono('despues', 'Pasar una página después', () => correr(i + 1), { disabled: i === ps.length - 1, 'data-foco': 'der' }))),
                crear('div', { class: 'co-tipos', role: 'group', 'aria-label': 'Qué lleva esta página' }, datos.tipos.map(([codigo, nombre]) =>
                    crear('button', { type: 'button', class: 'co-tipo', 'aria-pressed': String(codigo === p.tipo), 'data-foco': 'tipo' + codigo, click: function () { p.tipo = codigo; cambioHoja(); } },
                        crear('span', { class: 'co-tipo-dibujo co-tipo-dibujo--' + codigo }, crear('i'), crear('i'), crear('i'), crear('i')), crear('span', { texto: nombre })))),
                ...partes[p.tipo](),
            ]);
        }

        // ── Campos sueltos ──
        const CAMPOS = [...document.querySelectorAll('[data-armado]')];
        const llegar = c => { const pasos = c.dataset.armado.split('.'), clave = pasos.pop(); return [pasos.reduce((o, k) => o[k], estado), clave]; };
        function llenarCampos() {
            CAMPOS.forEach(function (c) {
                const [donde, clave] = llegar(c);
                if (c.type === 'checkbox') c.checked = donde[clave];
                else if (c.type === 'radio') c.checked = donde[clave] === c.value;
                else c.value = donde[clave];
            });
        }
        CAMPOS.forEach(c => c.addEventListener('input', function () {
            const [donde, clave] = llegar(c);
            donde[clave] = c.type === 'checkbox' ? c.checked : c.value;
            cambio();
        }));

        function pintar() { pintarPlato(); pintarRevista(); pintarEstuche(); }
        completar();
        llenarCampos();
        pintar();

        return {
            datos: () => ({ revista: estado.revista, plato: estado.plato, atrio: estado.atrio, estuche: estado.estuche }),
            fotos: () => fotos,
            /* Lo que se estaba editando antes de recargar la pantalla. */
            recuperar: function (guardado) {
                Object.assign(fotos, guardado.fotos);
                estado.revista = guardado.revista;
                estado.plato = guardado.plato;
                if (guardado.atrio) estado.atrio = guardado.atrio;          // un borrador de antes de que existieran
                if (guardado.estuche) estado.estuche = guardado.estuche;
                aMano = estado.plato.piezas.length > 0;
                aManoEstuche = estado.estuche.piezas.length > 0;
                completar();
                llenarCampos();
                pintar();
            },
            /* Mira qué está saliendo en la vista previa, para mostrar lo automático tal cual. */
            leer: function (doc) {
                const puestos = doc.querySelectorAll('[data-puesto]'), datosRevista = doc.getElementById('imRevista');
                if (doc.body && doc.body.matches('.kc-estuche')) {
                    const tonos = doc.documentElement.style;
                    panelEstuche.style.setProperty('--co-caja', tonos.getPropertyValue('--caja'));
                    panelEstuche.style.setProperty('--co-forro', tonos.getPropertyValue('--forro'));
                    enVistaEstuche = [...doc.querySelectorAll('[data-pieza]')].map(el => ({ producto: Number((el.getAttribute('href') || '').match(/(\d+)\//)?.[1]) || null, foto: '', vista: el.querySelector('img')?.dataset.foto || el.querySelector('img')?.src }));
                    if (!aManoEstuche) pintarEstuche();
                }
                if (puestos.length) {
                    const tonos = doc.documentElement.style;
                    cajaPlato.style.setProperty('--co-mesa', tonos.getPropertyValue('--fondo'));
                    cajaPlato.style.setProperty('--co-loza', tonos.getPropertyValue('--plato'));
                    enVista = [...puestos].map(el => ({ producto: Number((el.getAttribute('href') || '').match(/(\d+)\//)?.[1]) || null, foto: '', vista: el.querySelector('img')?.src }));
                    if (!aMano) pintarPlato();
                }
                if (datosRevista) {
                    impresa = JSON.parse(datosRevista.textContent);
                    tira.style.setProperty('--co-tinta', impresa.tintas.t1);
                    pintarRevista(cajaHoja.contains(document.activeElement) && document.activeElement.matches('input, textarea'));      // no se le saca el campo a quien está escribiendo
                }
            },
        };
    };
})();
