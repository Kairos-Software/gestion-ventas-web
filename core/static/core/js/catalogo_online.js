/* Pantalla "Catálogo online" — mudado desde configuracion.js (bloques
   formCatalogo/formSlide) cuando esta sección se sacó de Configuración
   a su propio ítem del menú. KaiConfirm/KaiToast/window.bootstrap ya
   están disponibles globalmente vía core/base.html. */
document.addEventListener('DOMContentLoaded', function () {
    // Sin placa de video el 3D se ve quieto en esta computadora: se avisa para que no parezca roto
    const placa = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    if (placa) placa.getExtension('WEBGL_lose_context')?.loseContext();
    else document.querySelectorAll('[data-sin-placa]').forEach(a => { a.hidden = false; });

    const formCatalogo = document.getElementById('formCatalogo');
    if (!formCatalogo) return;

    const csrf = () => formCatalogo.querySelector('[name=csrfmiddlewaretoken]').value;
    const urls = window.CONFIG_CATALOGO_URLS || {};
    const empresaUrls = window.CONFIG_EMPRESA_URLS || {};
    const defaults = window.CONFIG_CATALOGO_DEFAULTS || {};

    // ── Pedidos al sistema — siempre terminan en un JSON con la respuesta o con
    //    un `error` que se puede leer, también si se cortó internet, venció la
    //    sesión o el servidor contestó cualquier cosa. Las fotos salen achicadas:
    //    una de celular pesa más de lo que muchos servidores aceptan. ──
    async function pedir(url, opciones) {
        const fallo = error => ({ ok: false, json: async () => ({ error: error }) });
        opciones = { ...opciones };
        if (opciones.body instanceof FormData) opciones.body = await aligerar(opciones.body);
        let r, texto;
        try {
            r = await window.fetch(url, opciones);
            texto = await r.text();
        } catch (e) {
            return fallo('No hay conexión con el sistema. Revisá internet y probá de nuevo.');
        }
        try {
            const datos = JSON.parse(texto);
            if (!r.ok && !datos.error) datos.error = 'No se pudo completar. Probá de nuevo.';
            return { ok: r.ok, json: async () => datos };
        } catch (e) { /* no era JSON: lo que sigue */ }
        if (r.redirected || r.status === 401) return fallo('Se cerró tu sesión. Volvé a entrar al sistema y probá de nuevo.');
        if (r.status === 403) return fallo('El sistema no aceptó el cambio: puede haber vencido tu sesión. Recargá la página y probá de nuevo.');
        if (r.status === 413) return fallo('Esa foto pesa demasiado. Probá con una más liviana.');
        return fallo('El sistema tuvo un problema y no se guardó. Probá de nuevo en un momento.');
    }
    const LADO_FOTO = 2000;
    async function aligerar(fd) {
        const livianos = new FormData();
        for (const [clave, valor] of fd.entries()) livianos.append(clave, valor instanceof File ? await achicar(valor) : valor);
        return livianos;
    }
    async function achicar(archivo) {
        if (archivo.size < 900 * 1024 || !/^image\/(jpeg|png|webp)$/.test(archivo.type)) return archivo;
        try {
            const mapa = await createImageBitmap(archivo), escala = Math.min(1, LADO_FOTO / Math.max(mapa.width, mapa.height));
            const lienzo = document.createElement('canvas');
            lienzo.width = Math.round(mapa.width * escala);
            lienzo.height = Math.round(mapa.height * escala);
            lienzo.getContext('2d').drawImage(mapa, 0, 0, lienzo.width, lienzo.height);
            // Lo que puede venir sin fondo conserva la transparencia.
            const tipo = archivo.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
            const liviana = await new Promise(listo => lienzo.toBlob(listo, tipo, 0.88));
            if (!liviana || liviana.size >= archivo.size) return archivo;
            return new File([liviana], 'foto.' + liviana.type.split('/')[1].replace('jpeg', 'jpg'), { type: liviana.type });
        } catch (e) {
            return archivo;      // no se pudo leer acá: que decida el servidor
        }
    }

    // ── Default de color por plantilla — cada plantilla tiene su propia
    //    identidad (naranja/navy en "almacen", verde lima/índigo en "bento",
    //    oliva/celeste en "kinetic", que el dueño ve como Ronda, y
    //    negro/rojo en "lumina", que ve como Estuche). ──
    function colorDefaultPara(plantilla, campo) {
        if (plantilla === 'bento') {
            return campo === 'marca' ? (defaults.colorMarcaBento || '#6fa525') : (defaults.colorMarcaSecundarioBento || '#262b52');
        }
        if (plantilla === 'kinetic') {
            return campo === 'marca' ? (defaults.colorMarcaKinetic || '#4A5320') : (defaults.colorMarcaSecundarioKinetic || '#D3E3F3');
        }
        if (plantilla === 'lumina') {
            return campo === 'marca' ? (defaults.colorMarcaLumina || '#17161A') : (defaults.colorMarcaSecundarioLumina || '#B3122A');
        }
        if (plantilla === 'editorial') {
            return campo === 'marca' ? (defaults.colorMarcaEditorial || '#DDA63A') : (defaults.colorMarcaSecundarioEditorial || '#1E2126');
        }
        if (plantilla === 'imprenta') {
            return campo === 'marca' ? (defaults.colorMarcaImprenta || '#111827') : (defaults.colorMarcaSecundarioImprenta || '#B91C1C');
        }
        return campo === 'marca' ? (defaults.colorMarca || '#ff9343') : (defaults.colorMarcaSecundario || '#111e2f');
    }
    function colorDefaultActual(campo) {
        return colorDefaultPara(document.getElementById('idCatalogoPlantilla')?.value || 'almacen', campo);
    }

    // ── Colores por plantilla — las 4 tienen cada una su propio campo en
    //    el modelo, pero el panel solo muestra un par de inputs a la vez; acá se
    //    guarda en memoria el color de cada plantilla para no perderlo ni
    //    mezclarlo con el de otra al cambiar de plantilla sin haber
    //    guardado todavía. ──
    const coloresGuardados = window.CONFIG_CATALOGO_COLORES || {};
    function coloresIniciales(plantilla) {
        const guardado = coloresGuardados[plantilla] || {};
        return {
            marca: guardado.marca || colorDefaultPara(plantilla, 'marca'),
            secundario: guardado.secundario || colorDefaultPara(plantilla, 'secundario'),
            marcaTocada: !!guardado.marca,
            secundarioTocada: !!guardado.secundario,
        };
    }
    const coloresPorPlantilla = {
        almacen: coloresIniciales('almacen'),
        bento: coloresIniciales('bento'),
        lumina: coloresIniciales('lumina'),
        kinetic: coloresIniciales('kinetic'),
        editorial: coloresIniciales('editorial'),
        imprenta: coloresIniciales('imprenta'),
    };

    function guardarColoresVisiblesEn(plantilla) {
        if (!coloresPorPlantilla[plantilla]) return;
        coloresPorPlantilla[plantilla] = {
            marca: document.getElementById('idCatalogoColorMarca').value,
            secundario: document.getElementById('idCatalogoColorMarcaSecundario')?.value || '',
            marcaTocada: colorMarcaTocado,
            secundarioTocada: colorMarcaSecundarioTocado,
        };
    }

    function cargarColoresVisiblesDe(plantilla) {
        const c = coloresPorPlantilla[plantilla] || coloresIniciales(plantilla);
        document.getElementById('idCatalogoColorMarca').value = c.marca;
        const secundario = document.getElementById('idCatalogoColorMarcaSecundario');
        if (secundario) secundario.value = c.secundario;
        colorMarcaTocado = c.marcaTocada;
        colorMarcaSecundarioTocado = c.secundarioTocada;
        marcarPaleta();
    }

    const plantillaInicial = document.getElementById('idCatalogoPlantilla')?.value || 'almacen';
    let colorMarcaTocado = (coloresPorPlantilla[plantillaInicial] || {}).marcaTocada || false;
    let colorMarcaSecundarioTocado = (coloresPorPlantilla[plantillaInicial] || {}).secundarioTocada || false;
    // Fondo de Bento — a diferencia de marca/secundario, estos 2 inputs
    // NO se comparten/relabelean entre plantillas (están ocultos para las
    // otras 3 con data-plantilla-oculta), así que su valor en el DOM
    // siempre representa a Bento — no hace falta el vaivén de
    // guardar/cargar al cambiar de tab, solo el tracking de "tocado".
    let colorFondoTocado = !!(coloresGuardados.bento && coloresGuardados.bento.fondo);
    let colorFondoOscuroTocado = !!(coloresGuardados.bento && coloresGuardados.bento.fondoOscuro);

    // ── Vista previa (ver catalogo_vista.js) ──
    const cajaVista = document.getElementById('catalogoPreviewWrap');

    /* Lo que se escribe se ve en el momento; un instante después llega la página armada con eso (ver refrescar). */
    function aplicarValoresAlPreview() {
        const doc = vista.documento();
        if (!doc) return;
        const titulo = doc.getElementById('kcHeroTitulo');
        if (titulo) titulo.textContent = document.getElementById('idCatalogoHeroTitulo').value || defaults.heroTitulo || '';
        const subtitulo = doc.getElementById('kcHeroSubtitulo');
        if (subtitulo) subtitulo.textContent = document.getElementById('idCatalogoHeroSubtitulo').value || defaults.heroSubtitulo || '';
        const sobreNosotros = doc.getElementById('kcHistoriaTexto');
        if (sobreNosotros) sobreNosotros.textContent = document.getElementById('idCatalogoSobreNosotros').value || defaults.sobreNosotros || '';
        const contacto = doc.getElementById('kcContactoTexto');
        if (contacto) contacto.textContent = document.getElementById('idCatalogoContactoTexto').value || '';
        const navCatalogo = doc.getElementById('kcNavCatalogo');
        if (navCatalogo) navCatalogo.textContent = document.getElementById('idCatalogoNavCatalogo').value || defaults.navCatalogo || '';
        const navOfertas = doc.getElementById('kcNavOfertas');
        if (navOfertas) navOfertas.textContent = document.getElementById('idCatalogoNavOfertas').value || defaults.navOfertas || '';
        const navCombos = doc.getElementById('kcNavCombos');
        if (navCombos) navCombos.textContent = document.getElementById('idCatalogoNavCombos').value || defaults.navCombos || '';
        const navTienda = doc.getElementById('kcNavTienda');
        if (navTienda) navTienda.textContent = document.getElementById('idCatalogoNavTienda').value || defaults.navTienda || '';
        const instTitulo = doc.getElementById('kcInstTitulo');
        if (instTitulo) instTitulo.textContent = document.getElementById('idCatalogoInstTitulo').value || defaults.instTitulo || '';
        const instBajada = doc.getElementById('kcInstBajada');
        if (instBajada) instBajada.textContent = document.getElementById('idCatalogoInstBajada').value || defaults.instBajada || '';
        [1, 2, 3].forEach(function (n) {
            const tituloEl = doc.getElementById('kcDestacado' + n + 'Titulo');
            const inputTitulo = document.getElementById('idCatalogoDestacado' + n + 'Titulo');
            if (tituloEl && inputTitulo) tituloEl.textContent = inputTitulo.value || defaults['destacado' + n + 'Titulo'] || '';
            const textoEl = doc.getElementById('kcDestacado' + n + 'Texto');
            const inputTexto = document.getElementById('idCatalogoDestacado' + n + 'Texto');
            if (textoEl && inputTexto) textoEl.textContent = inputTexto.value || defaults['destacado' + n + 'Texto'] || '';
        });
        const color = document.getElementById('idCatalogoColorMarca').value || colorDefaultActual('marca');
        const colorSecundario = document.getElementById('idCatalogoColorMarcaSecundario')?.value || colorDefaultActual('secundario');
        if (doc.body && doc.body.matches('.kc-imprenta, .kc-estuche, .kc-atrio, .kc-ronda')) pintarTonos(doc, color, colorSecundario);
        if (doc.documentElement) {
            doc.documentElement.style.setProperty('--primary', color);
            doc.documentElement.style.setProperty('--primary-dark', `color-mix(in srgb, ${color} 80%, black)`);
            doc.documentElement.style.setProperty('--primary-soft', `color-mix(in srgb, ${color} 12%, white)`);
            doc.documentElement.style.setProperty('--navy', colorSecundario);
            doc.documentElement.style.setProperty('--navy-2', `color-mix(in srgb, ${colorSecundario} 82%, black)`);
            // Mismos 2 colores, variables de Bento — si el iframe cargado es
            // Almacén estas simplemente no se usan en ningún selector, no hacen nada.
            doc.documentElement.style.setProperty('--lime', color);
            doc.documentElement.style.setProperty('--lime-dark', `color-mix(in srgb, ${color} 80%, black)`);
            doc.documentElement.style.setProperty('--lime-soft', `color-mix(in srgb, ${color} 12%, white)`);
            doc.documentElement.style.setProperty('--indigo', colorSecundario);
            doc.documentElement.style.setProperty('--indigo-2', `color-mix(in srgb, ${colorSecundario} 82%, black)`);

            // Fondo de Bento — 2 valores (claro/oscuro) que un solo setProperty
            // no puede expresar (el oscuro solo vale bajo html[data-theme="dark"]),
            // así que se inyecta un <style> chiquito en el <head> del iframe —
            // mismo mecanismo que ya usa bento/base.html en la página real.
            const colorFondo = document.getElementById('idCatalogoColorFondo')?.value || defaults.colorFondoBento || '#faf9f6';
            const colorFondoOscuro = document.getElementById('idCatalogoColorFondoOscuro')?.value || defaults.colorFondoOscuroBento || '#121320';
            let estiloFondoPreview = doc.getElementById('kcPreviewColorFondo');
            if (!estiloFondoPreview && doc.head) {
                estiloFondoPreview = doc.createElement('style');
                estiloFondoPreview.id = 'kcPreviewColorFondo';
                doc.head.appendChild(estiloFondoPreview);
            }
            if (estiloFondoPreview) {
                estiloFondoPreview.textContent = `:root{--paper:${colorFondo};} html[data-theme="dark"]{--paper:${colorFondoOscuro};}`;
            }
        }
    }

    // ── Imprenta, Estuche y Atrio: de dos colores salen todos los tonos y siempre se
    //    leen. La cuenta vive en el servidor (catalogo/tintas.py); acá solo se aplica. ──
    let tonosPedidos = '';
    function pintarTonos(doc, principal, secundario) {
        const plantilla = doc.body.matches('.kc-atrio') ? 'editorial' : doc.body.matches('.kc-estuche') ? 'lumina' : doc.body.matches('.kc-ronda') ? 'kinetic' : 'imprenta';
        const consulta = new URLSearchParams({ plantilla: plantilla, principal: principal, secundario: secundario }).toString();
        if (doc.documentElement.dataset.tonos === consulta) return;
        doc.documentElement.dataset.tonos = tonosPedidos = consulta;
        pedir(urls.tonos + '?' + consulta)
            .then(r => r.ok ? r.json() : Promise.reject(r.status))
            .then(function (tonos) {
                if (consulta !== tonosPedidos) return;   // ya se eligió otro color
                Object.keys(tonos).forEach(function (t) {
                    doc.documentElement.style.setProperty('--' + t.replace('_', '-'), tonos[t]);
                });
                const ventana = doc.defaultView;
                if (ventana) ventana.dispatchEvent(new ventana.CustomEvent('catalogo:tonos', { detail: tonos }));
            })
            .catch(function () { delete doc.documentElement.dataset.tonos; });
    }

    const paletas = document.querySelectorAll('.co-paleta');
    function marcarPaleta() {
        const elegidos = ['idCatalogoColorMarca', 'idCatalogoColorMarcaSecundario'].map(id => document.getElementById(id).value.toLowerCase()).join();
        paletas.forEach(function (p) {
            p.setAttribute('aria-pressed', String([p.dataset.principal, p.dataset.secundario].join().toLowerCase() === elegidos));
        });
    }
    paletas.forEach(function (p) {
        p.addEventListener('click', function () {
            document.getElementById('idCatalogoColorMarca').value = p.dataset.principal;
            document.getElementById('idCatalogoColorMarcaSecundario').value = p.dataset.secundario;
            colorMarcaTocado = colorMarcaSecundarioTocado = true;
            marcarPaleta();
            aplicarValoresAlPreview();
            cambio();
        });
    });
    ['idCatalogoColorMarca', 'idCatalogoColorMarcaSecundario'].forEach(id => document.getElementById(id)?.addEventListener('input', marcarPaleta));
    marcarPaleta();

    // Los selectores de producto de Imprenta copian las opciones del que ya está
    // en la página: así la lista completa no viaja cuatro veces más.
    document.querySelectorAll('select[data-opciones-de]').forEach(function (sel) {
        document.getElementById(sel.dataset.opcionesDe).querySelectorAll('option:not([value=""])').forEach(function (o) {
            sel.add(new Option(o.textContent, o.value));
        });
        sel.value = sel.dataset.elegido || '';
        if (sel.selectedIndex < 0) sel.value = '';   // el elegido ya no está publicado
    });

    document.getElementById('idCatalogoColorMarca')?.addEventListener('input', function () { colorMarcaTocado = true; });
    document.getElementById('idCatalogoColorMarcaSecundario')?.addEventListener('input', function () { colorMarcaSecundarioTocado = true; });
    document.getElementById('idCatalogoColorFondo')?.addEventListener('input', function () { colorFondoTocado = true; });
    document.getElementById('idCatalogoColorFondoOscuro')?.addEventListener('input', function () { colorFondoOscuroTocado = true; });

    document.getElementById('btnResetColorMarca')?.addEventListener('click', function () {
        document.getElementById('idCatalogoColorMarca').value = colorDefaultActual('marca');
        colorMarcaTocado = false;
        guardarColoresVisiblesEn(inputPlantilla.value);
        marcarPaleta();
        aplicarValoresAlPreview();
        cambio();
    });

    document.getElementById('btnResetColorMarcaSecundario')?.addEventListener('click', function () {
        document.getElementById('idCatalogoColorMarcaSecundario').value = colorDefaultActual('secundario');
        colorMarcaSecundarioTocado = false;
        guardarColoresVisiblesEn(inputPlantilla.value);
        marcarPaleta();
        aplicarValoresAlPreview();
        cambio();
    });

    document.getElementById('btnResetColorFondo')?.addEventListener('click', function () {
        document.getElementById('idCatalogoColorFondo').value = defaults.colorFondoBento || '#faf9f6';
        colorFondoTocado = false;
        aplicarValoresAlPreview();
        cambio();
    });

    document.getElementById('btnResetColorFondoOscuro')?.addEventListener('click', function () {
        document.getElementById('idCatalogoColorFondoOscuro').value = defaults.colorFondoOscuroBento || '#121320';
        colorFondoOscuroTocado = false;
        aplicarValoresAlPreview();
        cambio();
    });


    // ── Tabs: la columna izquierda muestra un solo panel a la vez; los
    //    botones viven arriba de la vista previa (columna derecha) a
    //    pedido del usuario, pero controlan qué panel se ve a la izquierda ──
    const tabs = document.querySelectorAll('.co-tab');
    const panels = document.querySelectorAll('.co-panel');
    // Restaura la pestaña donde estaba el usuario cuando algo (galería,
    // slides) necesita recargar la página entera — ver recargarPreservandoTab()
    // más abajo. Sin esto, cualquier recarga completa perdía el lugar donde
    // se estaba trabajando y volvía siempre a "Plantillas".
    let tabActiva = sessionStorage.getItem('coTabActiva') || 'plantillas';
    sessionStorage.removeItem('coTabActiva');

    // Único punto de recarga completa de la página. Vuelve a la misma solapa y
    // con lo que se estaba editando sin guardar (ver recuperar, al final).
    let recargando = false;
    function recargarPreservandoTab() {
        recargando = true;
        sessionStorage.setItem('coTabActiva', tabActiva);
        if (haySinGuardar()) sessionStorage.setItem('coSinGuardar', JSON.stringify(loQueHay()));
        window.location.reload();
    }

    function mostrarPanel(tabId) {
        tabActiva = tabId;
        panels.forEach(function (panel) {
            const coincideTab = panel.dataset.panel === tabId;
            const coincidePlantilla = !panel.dataset.plantilla || panel.dataset.plantilla.split(',').indexOf(inputPlantilla.value) !== -1;
            panel.style.display = (coincideTab && coincidePlantilla) ? '' : 'none';
        });
        tabs.forEach(function (btn) {
            btn.classList.toggle('co-tab--activa', btn.dataset.tab === tabId);
        });
    }

    tabs.forEach(function (btn) {
        btn.addEventListener('click', function () {
            mostrarPanel(btn.dataset.tab);
            const destino = btn.dataset.preview || 'home';
            if (destino !== paginaVista) vista.ir(destino);
        });
    });

    // ── Toggle de tabs/campos por plantilla — corre al cargar y al elegir una
    //    card (ej: la tab "Hero" solo tiene sentido con la plantilla Almacén) ──
    const inputPlantilla = document.getElementById('idCatalogoPlantilla');
    function aplicarToggleDataPlantilla() {
        if (!inputPlantilla) return;
        let tabActivaVisible = false;      // hay una "Portada" por plantilla: alcanza con que se vea la de la elegida
        tabs.forEach(function (btn) {
            const restringida = btn.dataset.plantillaTab;
            const visible = !restringida || restringida === inputPlantilla.value;
            btn.hidden = !visible;
            if (visible && btn.dataset.tab === tabActiva) tabActivaVisible = true;
        });
        mostrarPanel(tabActivaVisible ? tabActiva : 'plantillas');

        // ── Campos sueltos dentro de un panel compartido (ej. "Apariencia")
        //    que no aplican a alguna plantilla puntual — a diferencia de
        //    data-plantilla arriba (que es "mostrar SOLO para esta"), acá es
        //    al revés: "ocultar PARA esta/estas" (soporta lista separada por
        //    comas), porque el campo sí vale para el resto. ──
        document.querySelectorAll('[data-plantilla-oculta]').forEach(function (el) {
            const ocultarEn = el.dataset.plantillaOculta.split(',').map(function (s) { return s.trim(); });
            el.style.display = ocultarEn.indexOf(inputPlantilla.value) !== -1 ? 'none' : '';
        });
    }
    aplicarToggleDataPlantilla();

    // ── Elegir plantilla desde las tarjetas ──
    function marcarTarjeta(valor) {
        document.querySelectorAll('.co-card-plantilla').forEach(function (c) {
            const elegida = c.dataset.plantillaValor === valor;
            c.classList.toggle('co-card-plantilla--activa', elegida);
            c.setAttribute('aria-pressed', String(elegida));
        });
    }
    document.querySelectorAll('.co-card-plantilla').forEach(function (card) {
        card.addEventListener('click', function () {
            const valor = card.dataset.plantillaValor;
            if (!inputPlantilla || inputPlantilla.value === valor) return;

            // Guardar en memoria el color de la plantilla que se deja atrás
            // antes de cambiar — así no se pierde ni se mezcla con el de la
            // plantilla nueva (cada una tiene su propio campo, ver arriba).
            guardarColoresVisiblesEn(inputPlantilla.value);
            inputPlantilla.value = valor;
            cargarColoresVisiblesDe(valor);

            marcarTarjeta(valor);
            aplicarToggleDataPlantilla();
            cambio(0);
        });
    });

    // El valor a guardar de un color: '' si nunca se tocó para esa plantilla
    // (mantiene el "usa el default" del modelo), el hex elegido si sí.
    function valorColorGuardado(plantilla, campo) {
        const c = coloresPorPlantilla[plantilla];
        const tocada = campo === 'marca' ? c.marcaTocada : c.secundarioTocada;
        if (!tocada) return '';
        return campo === 'marca' ? c.marca : c.secundario;
    }

    // Todo lo que define cómo se ve el catálogo: lo mismo para guardar y para la vista previa.
    function datosDelCatalogo() {
        // Los colores que se ven son los de la plantilla elegida: se anotan junto a los de las demás.
        guardarColoresVisiblesEn(inputPlantilla.value);
        const armados = armado.datos();
        return {
                imprenta_revista:   armados.revista,
                kinetic_plato:      armados.plato,
                editorial_muros:    armados.atrio,
                lumina_estuche:     armados.estuche,
                plantilla:          document.getElementById('idCatalogoPlantilla').value,
                hero_titulo:        document.getElementById('idCatalogoHeroTitulo').value,
                hero_subtitulo:     document.getElementById('idCatalogoHeroSubtitulo').value,
                hero_producto:      document.getElementById('idCatalogoHeroProducto')?.value || '',
                hero_imagen_sin_fondo: document.getElementById('idCatalogoHeroSinFondo')?.checked || false,
                tiles_destacados_titulo: document.getElementById('idCatalogoTilesTitulo')?.value || '',
                mostrar_historia_en_home: document.getElementById('idCatalogoMostrarHistoriaHome') ? document.getElementById('idCatalogoMostrarHistoriaHome').checked : true,
                cta_final_titulo:     document.getElementById('idCatalogoCtaFinalTitulo')?.value || '',
                cta_final_texto:      document.getElementById('idCatalogoCtaFinalTexto')?.value || '',
                cta_final_boton_texto: document.getElementById('idCatalogoCtaFinalBotonTexto')?.value || '',
                cta_final_boton_url:  document.getElementById('idCatalogoCtaFinalBotonUrl')?.value || '',
                hero_spot2_producto: document.getElementById('idCatalogoHeroSpot2Producto')?.value || '',
                directo_hero_producto1: document.getElementById('idCatalogoDirectoHeroProducto1')?.value || '',
                directo_hero_producto2: document.getElementById('idCatalogoDirectoHeroProducto2')?.value || '',
                directo_hero_producto3: document.getElementById('idCatalogoDirectoHeroProducto3')?.value || '',
                sobre_nosotros:     document.getElementById('idCatalogoSobreNosotros').value,
                contacto_texto:     document.getElementById('idCatalogoContactoTexto').value,
                color_marca:        valorColorGuardado('almacen', 'marca'),
                color_marca_secundario: valorColorGuardado('almacen', 'secundario'),
                color_marca_bento:      valorColorGuardado('bento', 'marca'),
                color_marca_secundario_bento: valorColorGuardado('bento', 'secundario'),
                color_marca_lumina:     valorColorGuardado('lumina', 'marca'),
                color_marca_secundario_lumina: valorColorGuardado('lumina', 'secundario'),
                color_marca_kinetic:    valorColorGuardado('kinetic', 'marca'),
                color_marca_secundario_kinetic: valorColorGuardado('kinetic', 'secundario'),
                color_marca_editorial:  valorColorGuardado('editorial', 'marca'),
                color_marca_secundario_editorial: valorColorGuardado('editorial', 'secundario'),
                color_marca_imprenta:  valorColorGuardado('imprenta', 'marca'),
                color_marca_secundario_imprenta: valorColorGuardado('imprenta', 'secundario'),
                imprenta_tapa_producto: document.getElementById('idCatalogoImprentaTapaProducto').value,
                imprenta_revista_3d:    document.getElementById('idCatalogoImprentaRevista3d').checked,
                imprenta_destacado1:    document.getElementById('idCatalogoImprentaDestacado1').value,
                imprenta_destacado2:    document.getElementById('idCatalogoImprentaDestacado2').value,
                imprenta_destacado3:    document.getElementById('idCatalogoImprentaDestacado3').value,
                editorial_portada_producto: document.getElementById('idCatalogoEditorialPortadaProducto').value,
                editorial_recorrido_3d:     document.getElementById('idCatalogoEditorialRecorrido3d').checked,
                color_fondo_bento:        colorFondoTocado ? document.getElementById('idCatalogoColorFondo').value : '',
                color_fondo_bento_oscuro: colorFondoOscuroTocado ? document.getElementById('idCatalogoColorFondoOscuro').value : '',
                kinetic_portada_producto:  document.getElementById('idCatalogoKineticPortadaProducto').value,
                kinetic_giro_3d:           document.getElementById('idCatalogoKineticGiro3d').checked,
                kinetic_hero_stat1_titulo: document.getElementById('idCatalogoKineticStat1Titulo')?.value || '',
                kinetic_hero_stat1_valor:  document.getElementById('idCatalogoKineticStat1Valor')?.value || '',
                kinetic_hero_stat2_titulo: document.getElementById('idCatalogoKineticStat2Titulo')?.value || '',
                kinetic_hero_stat2_valor:  document.getElementById('idCatalogoKineticStat2Valor')?.value || '',
                kinetic_hero_stat3_titulo: document.getElementById('idCatalogoKineticStat3Titulo')?.value || '',
                kinetic_hero_stat3_valor:  document.getElementById('idCatalogoKineticStat3Valor')?.value || '',
                nav_catalogo_label: document.getElementById('idCatalogoNavCatalogo').value,
                nav_ofertas_label:  document.getElementById('idCatalogoNavOfertas').value,
                nav_combos_label:   document.getElementById('idCatalogoNavCombos').value,
                nav_tienda_label:   document.getElementById('idCatalogoNavTienda').value,
                institucional_titulo: document.getElementById('idCatalogoInstTitulo').value,
                institucional_bajada: document.getElementById('idCatalogoInstBajada').value,
                destacado1_titulo: document.getElementById('idCatalogoDestacado1Titulo').value,
                destacado1_texto:  document.getElementById('idCatalogoDestacado1Texto').value,
                destacado2_titulo: document.getElementById('idCatalogoDestacado2Titulo').value,
                destacado2_texto:  document.getElementById('idCatalogoDestacado2Texto').value,
                destacado3_titulo: document.getElementById('idCatalogoDestacado3Titulo').value,
                destacado3_texto:  document.getElementById('idCatalogoDestacado3Texto').value,
                horarios_texto:    document.getElementById('idCatalogoHorarios').value,
                instagram_url:     document.getElementById('idCatalogoInstagram').value,
                facebook_url:      document.getElementById('idCatalogoFacebook').value,
                tiktok_url:        document.getElementById('idCatalogoTiktok').value,
        };
    }

    // Datos de la empresa (pestaña "Contacto") — misma tabla y mismo endpoint que
    // Configuración → Empresa. Razón social, CUIT y condición de IVA no se
    // muestran acá pero viajan igual (ver nota en el template).
    function datosDeEmpresa() {
        return {
            nombre_comercial: document.getElementById('idCatalogoEmpresaNombre').value,
            eslogan:          document.getElementById('idCatalogoEmpresaEslogan').value,
            domicilio:        document.getElementById('idCatalogoEmpresaDomicilio').value,
            telefono:         document.getElementById('idCatalogoEmpresaTelefono').value,
            email:            document.getElementById('idCatalogoEmpresaEmail').value,
            razon_social:     document.getElementById('idCatalogoEmpresaRazonSocial').value,
            cuit:             document.getElementById('idCatalogoEmpresaCuit').value,
            condicion_iva:    document.getElementById('idCatalogoEmpresaCondicionIva').value,
        };
    }

    // ── Armadores del plato y de la revista (ver catalogo_armado.js) ──
    const leerJson = id => JSON.parse(document.getElementById(id).textContent);
    const productosParaElegir = leerJson('coProductos');
    const armado = window.ArmadoCatalogo({
        datos: leerJson('coArmado'),
        productos: productosParaElegir,
        alCambiar: () => cambio(),
        mostrar: (selector, avance) => { if (paginaVista === 'home') vista.mostrar(selector, avance); },
        subirFoto: async function (archivo) {
            const fd = new FormData();
            fd.append('imagen', archivo);
            return (await pedir(urls.foto, { method: 'POST', headers: { 'X-CSRFToken': csrf() }, body: fd })).json();
        },
    });

    // ── La vista previa y lo que falta guardar ──
    const barra = document.getElementById('coGuardar'), msg = document.getElementById('catalogoMsg');
    const btnGuardar = document.getElementById('btnGuardarCatalogo'), avisoVista = document.getElementById('coVistaAviso');
    const productoDeMuestra = productosParaElegir.find(p => p.foto) || productosParaElegir[0];
    let paginaVista = '';
    const vista = window.VistaCatalogo({
        caja: cajaVista,
        paginas: {
            home: window.CATALOGO_HOME_URL, tienda: window.CATALOGO_INSTITUCIONAL_URL,
            producto: window.CATALOGO_PRODUCTO_URL.replace('/0/', '/' + (productoDeMuestra ? productoDeMuestra.id : 0) + '/'),
        },
        plantilla: () => inputPlantilla.value,
        alLeer: doc => armado.leer(doc),
        alMostrar: function () {
            if (JSON.stringify(borradorActual()) !== borradorEnviado) aplicarValoresAlPreview();      // siguió escribiendo mientras se armaba
        },
        alCambiarPagina: function (cual) {
            paginaVista = cual;
            document.querySelectorAll('[data-vista-pagina]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.vistaPagina === cual)));
        },
        alFallar: function (texto) {
            avisoVista.hidden = !texto;
            if (texto) document.getElementById('coVistaAvisoTexto').textContent = texto;
        },
        alSalir: () => KaiToast.show('Ese enlace sale del catálogo: en la vista previa no se abre.', 'info'),
    });

    // Lo que ve la vista previa: lo del catálogo más los datos del negocio que se muestran.
    const borradorActual = () => ({ ...datosDelCatalogo(), empresa: datosDeEmpresa() });
    const huella = () => JSON.stringify(borradorActual());
    let guardado = huella(), borradorEnviado = guardado, guardando = false;
    const haySinGuardar = () => huella() !== guardado;

    let enviando = false, otraVez = false, espera;
    async function refrescar() {
        if (enviando) { otraVez = true; return; }
        const ahora = huella();
        if (ahora === borradorEnviado) return;
        enviando = true;
        const data = await (await pedir(urls.borrador, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf() }, body: ahora,
        })).json();
        enviando = false;
        if (data.error) {
            avisoVista.hidden = false;
            document.getElementById('coVistaAvisoTexto').textContent = data.error;
        } else {
            borradorEnviado = ahora;
            vista.recargar();
        }
        if (otraVez) { otraVez = false; refrescar(); }
    }
    function mostrarEstado(texto, error) {
        const falta = haySinGuardar();
        barra.classList.toggle('co-guardar-bar--pendiente', falta);
        msg.style.color = error ? '#e11d48' : falta ? 'var(--text-primary)' : 'var(--success)';
        msg.textContent = texto || (falta ? 'Hay cambios sin guardar' : '');
    }
    function cambio(demora) {
        mostrarEstado();
        clearTimeout(espera);
        espera = setTimeout(refrescar, demora === undefined ? 600 : demora);
    }
    formCatalogo.addEventListener('input', function (e) {
        if (!e.target.id.startsWith('idCatalogo')) return;
        aplicarValoresAlPreview();
        cambio();
    });

    // Al tocar un bloque del panel, la vista previa va a esa parte del catálogo.
    formCatalogo.addEventListener('focusin', function (e) {
        const bloque = e.target.closest('[data-mira]');
        if (bloque && paginaVista === 'home') vista.mostrar(bloque.dataset.mira, bloque.dataset.mira === '#kcHero' ? 0 : undefined);
    });

    document.querySelectorAll('[data-vista-pagina]').forEach(b => b.addEventListener('click', () => vista.ir(b.dataset.vistaPagina)));
    function elegirEquipo(cual) {
        document.querySelectorAll('[data-vista-equipo]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.vistaEquipo === cual)));
        vista.equipo(cual);
        try { localStorage.setItem('coEquipo', cual); } catch (e) { /* sin permiso para guardar: arranca en el de siempre */ }
    }
    document.querySelectorAll('[data-vista-equipo]').forEach(b => b.addEventListener('click', () => elegirEquipo(b.dataset.vistaEquipo)));
    document.getElementById('btnVistaReintentar').addEventListener('click', () => vista.reintentar());

    // ── En grande: en la computadora para mirar con detalle; en el celular, la forma de verla. ──
    const marcoVista = document.getElementById('coVista'), btnCerrarVista = document.getElementById('btnVistaCerrar');
    let abrioVista = null;
    function verEnGrande(si) {
        marcoVista.classList.toggle('co-vista--grande', si);
        document.body.style.overflow = si ? 'hidden' : '';
        if (si) { abrioVista = document.activeElement; btnCerrarVista.focus(); } else if (abrioVista) abrioVista.focus();
    }
    document.querySelectorAll('[data-ver-vista]').forEach(b => b.addEventListener('click', () => verEnGrande(true)));
    btnCerrarVista.addEventListener('click', () => verEnGrande(false));
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && marcoVista.classList.contains('co-vista--grande')) verEnGrande(false); });

    window.addEventListener('beforeunload', function (e) { if (!recargando && haySinGuardar()) e.preventDefault(); });

    // ── Guardar ──
    formCatalogo.addEventListener('submit', async function (e) {
        e.preventDefault();
        if (guardando) return;
        guardando = btnGuardar.disabled = true;
        mostrarEstado('Guardando…');
        const ahora = huella(), datos = JSON.parse(ahora), antes = JSON.parse(guardado), empresa = datos.empresa;
        const enviar = async (url, body) => (await pedir(url, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf() }, body: JSON.stringify(body),
        })).json();
        delete datos.empresa;
        // Los datos del negocio se guardan solo si se tocaron: piden otro permiso, y quien edita el catálogo puede no tenerlo.
        const tocoEmpresa = JSON.stringify(empresa) !== JSON.stringify(antes.empresa);
        const [delCatalogo, deEmpresa] = await Promise.all([enviar(urls.guardar, datos), tocoEmpresa ? enviar(empresaUrls.guardar, empresa) : {}]);
        guardando = btnGuardar.disabled = false;
        // Lo que se guardó, guardado está: si una de las dos falla, queda pendiente solo esa.
        guardado = JSON.stringify({ ...(delCatalogo.error ? antes : datos), empresa: deEmpresa.error ? antes.empresa : empresa });
        const error = delCatalogo.error || (deEmpresa.error && 'El catálogo se guardó, pero los datos del negocio no: ' + deEmpresa.error);
        if (!delCatalogo.error) borradorEnviado = '';       // el servidor ya no tiene el borrador
        mostrarEstado(error || (haySinGuardar() ? '' : 'Guardado. Ya lo ve tu público.'), !!error);
        if (!error) { borradorEnviado = ahora; vista.recargar(); }
        if (haySinGuardar()) refrescar();
    });

    // ── Seguir donde se estaba después de una recarga ──
    const CAMPOS_PROPIOS = () => formCatalogo.querySelectorAll('input[id^="idCatalogo"], select[id^="idCatalogo"], textarea[id^="idCatalogo"]');
    function loQueHay() {
        guardarColoresVisiblesEn(inputPlantilla.value);
        const campos = {};
        CAMPOS_PROPIOS().forEach(c => { campos[c.id] = c.type === 'checkbox' ? c.checked : c.value; });
        return { campos: campos, colores: coloresPorPlantilla, fondo: [colorFondoTocado, colorFondoOscuroTocado], armado: { ...armado.datos(), fotos: armado.fotos() } };
    }
    function recuperar() {
        const texto = sessionStorage.getItem('coSinGuardar');
        sessionStorage.removeItem('coSinGuardar');
        if (!texto) return;
        const habia = JSON.parse(texto);
        CAMPOS_PROPIOS().forEach(function (c) {
            if (!(c.id in habia.campos)) return;
            if (c.type === 'checkbox') c.checked = habia.campos[c.id]; else c.value = habia.campos[c.id];
        });
        Object.assign(coloresPorPlantilla, habia.colores);
        [colorFondoTocado, colorFondoOscuroTocado] = habia.fondo;
        armado.recuperar(habia.armado);
        cargarColoresVisiblesDe(inputPlantilla.value);
        marcarTarjeta(inputPlantilla.value);
        aplicarToggleDataPlantilla();
    }
    recuperar();
    mostrarEstado();
    let equipoGuardado = null;
    try { equipoGuardado = localStorage.getItem('coEquipo'); } catch (e) { /* ídem */ }
    elegirEquipo(equipoGuardado || (cajaVista.clientWidth < 560 ? 'celular' : 'computadora'));
    const solapa = document.querySelector('.co-tab--activa');
    vista.ir((solapa && solapa.dataset.preview) || 'home');
    if (haySinGuardar()) refrescar();

    // ── Fotos sueltas (portadas, tarjetas, logo): se publican al subirlas ──
    function cajaDeFoto(entrada, btnEliminar, caja, url, opciones) {
        const { campo = 'imagen', vacio = 'Sin imagen' } = opciones || {};
        const input = document.getElementById(entrada), btn = document.getElementById(btnEliminar), muestra = document.getElementById(caja);
        if (!input || !btn || !muestra) return;
        async function enviar(metodo, body) {
            muestra.setAttribute('aria-busy', 'true');
            const data = await (await pedir(url, { method: metodo, headers: { 'X-CSRFToken': csrf() }, body: body })).json();
            muestra.removeAttribute('aria-busy');
            if (data.error) { KaiToast.show(data.error, 'danger'); return; }
            const foto = data.imagen_url || data.logo_url;
            muestra.replaceChildren();
            if (foto) { const img = new Image(); img.alt = ''; img.src = foto; muestra.append(img); } else {
                const texto = document.createElement('span');
                texto.className = 'co-sin-foto';
                texto.textContent = vacio;
                muestra.append(texto);
            }
            btn.style.display = foto ? 'inline-block' : 'none';
            vista.recargar();
        }
        input.addEventListener('change', function () {
            const archivo = input.files[0];
            input.value = '';
            if (!archivo) return;
            const fd = new FormData();
            fd.append(campo, archivo);
            enviar('POST', fd);
        });
        btn.addEventListener('click', () => enviar('DELETE'));
    }
    cajaDeFoto('inputCatalogoHero', 'btnEliminarCatalogoHero', 'catalogoHeroPreviewBox', urls.heroImagen);
    cajaDeFoto('inputCatalogoHeroSpot1', 'btnEliminarCatalogoHeroSpot1', 'catalogoHeroSpot1PreviewBox', urls.heroSpot1Imagen);
    cajaDeFoto('inputCatalogoHeroSpot2', 'btnEliminarCatalogoHeroSpot2', 'catalogoHeroSpot2PreviewBox', urls.heroSpot2Imagen);
    cajaDeFoto('inputCatalogoImprentaTapa', 'btnEliminarCatalogoImprentaTapa', 'catalogoImprentaTapaPreviewBox', urls.imprentaTapaImagen);
    cajaDeFoto('inputCatalogoEditorialPortada', 'btnEliminarCatalogoEditorialPortada', 'catalogoEditorialPortadaPreviewBox', urls.editorialPortadaImagen);
    cajaDeFoto('inputCatalogoCtaFinalImagen', 'btnEliminarCatalogoCtaFinalImagen', 'catalogoCtaFinalImagenPreviewBox', urls.ctaFinalImagen);
    cajaDeFoto('inputCatalogoKineticFondo', 'btnEliminarCatalogoKineticFondo', 'catalogoKineticFondoPreviewBox', urls.kineticHeroFondo);
    cajaDeFoto('inputCatalogoInstImagen', 'btnEliminarCatalogoInstImagen', 'catalogoInstImagenPreviewBox', urls.institucionalImagen);
    cajaDeFoto('inputCatalogoEmpresaLogo', 'btnEliminarCatalogoEmpresaLogo', 'catalogoEmpresaLogoPreviewBox', empresaUrls.logo, { campo: 'logo', vacio: 'Sin logo' });

    // ── Galería de fotos de "La tienda" — a diferencia de los slides, la
    //    foto se sube en un solo paso (no hay ningún campo de texto
    //    obligatorio que la bloquee) — ver CatalogoGaleriaImagenAjax. ──
    const urlsGaleria = window.CONFIG_GALERIA_URLS || {};
    document.getElementById('inputGaleriaImagen')?.addEventListener('change', function () {
        if (!this.files[0]) return;
        const msg = document.getElementById('galeriaMsg');
        const fd = new FormData();
        fd.append('imagen', this.files[0]);
        pedir(urlsGaleria.imagen, {
            method: 'POST',
            headers: { 'X-CSRFToken': csrf() },
            body: fd,
        })
        .then(r => r.json())
        .then(data => {
            if (data.error) {
                msg.style.color = '#e11d48';
                msg.textContent = data.error;
                return;
            }
            recargarPreservandoTab();
        });
        this.value = '';
    });

    document.querySelectorAll('.btn-eliminar-galeria').forEach(function (btn) {
        btn.addEventListener('click', async function () {
            const item = btn.closest('.galeria-item-admin');
            const ok = await KaiConfirm('¿Seguro que querés eliminar esta foto?');
            if (!ok) return;
            pedir(urlsGaleria.eliminar, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf() },
                body: JSON.stringify({ pk: item.dataset.pk }),
            })
            .then(r => r.json())
            .then(data => {
                if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                recargarPreservandoTab();
            });
        });
    });

    // ── Slides del carrusel (plantilla "Bento") ──
    const formSlide = document.getElementById('formSlide');
    if (formSlide) {
        const csrfSlide = () => formSlide.querySelector('[name=csrfmiddlewaretoken]').value;
        const urlsSlide = window.CONFIG_SLIDES_URLS || {};
        const modalEl = document.getElementById('slideModal');
        const modal = window.bootstrap ? new bootstrap.Modal(modalEl) : null;
        let slideImagenFile = null;

        function limpiarFormSlide() {
            document.getElementById('slidePk').value = '';
            document.getElementById('slideEyebrow').value = '';
            document.getElementById('slideTitulo').value = '';
            document.getElementById('slideDescripcion').value = '';
            document.getElementById('slideCtaTexto').value = '';
            document.getElementById('slideImagenPreviewBox').innerHTML =
                '<span style="font-size:0.6rem; color:var(--text-muted);">Sin imagen</span>';
            document.getElementById('slideMsg').textContent = '';
            slideImagenFile = null;
        }

        document.getElementById('btnNuevoSlide')?.addEventListener('click', function () {
            limpiarFormSlide();
            document.getElementById('slideModalLabel').textContent = 'Nuevo slide';
        });

        document.querySelectorAll('.btn-editar-slide').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const row = btn.closest('.slide-row');
                limpiarFormSlide();
                document.getElementById('slideModalLabel').textContent = 'Editar slide';
                document.getElementById('slidePk').value = row.dataset.pk;
                document.getElementById('slideEyebrow').value = row.dataset.eyebrow;
                document.getElementById('slideTitulo').value = row.dataset.titulo;
                document.getElementById('slideDescripcion').value = row.dataset.descripcion;
                document.getElementById('slideCtaTexto').value = row.dataset.ctaTexto;
                const imgActual = row.querySelector('.config-logo-box img');
                if (imgActual) {
                    document.getElementById('slideImagenPreviewBox').innerHTML = `<img src="${imgActual.src}" alt="">`;
                }
                if (modal) modal.show();
            });
        });

        document.getElementById('inputSlideImagen').addEventListener('change', function () {
            if (!this.files[0]) return;
            slideImagenFile = this.files[0];
            document.getElementById('slideImagenPreviewBox').innerHTML =
                `<img src="${URL.createObjectURL(slideImagenFile)}" alt="">`;
        });

        document.querySelectorAll('.btn-eliminar-slide').forEach(function (btn) {
            btn.addEventListener('click', async function () {
                const row = btn.closest('.slide-row');
                const ok = await KaiConfirm(`¿Seguro que querés eliminar el slide "${row.dataset.titulo}"?`);
                if (!ok) return;
                pedir(urlsSlide.eliminar, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfSlide() },
                    body: JSON.stringify({ pk: row.dataset.pk }),
                })
                .then(r => r.json())
                .then(data => {
                    if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                    recargarPreservandoTab();
                });
            });
        });

        formSlide.addEventListener('submit', function (e) {
            e.preventDefault();
            const msg = document.getElementById('slideMsg');
            const pk = document.getElementById('slidePk').value || null;
            pedir(urlsSlide.guardar, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfSlide() },
                body: JSON.stringify({
                    pk: pk,
                    eyebrow: document.getElementById('slideEyebrow').value,
                    titulo: document.getElementById('slideTitulo').value,
                    descripcion: document.getElementById('slideDescripcion').value,
                    cta_texto: document.getElementById('slideCtaTexto').value,
                }),
            })
            .then(r => r.json())
            .then(data => {
                if (data.error) {
                    msg.style.color = '#e11d48';
                    msg.textContent = data.error;
                    return;
                }
                if (!slideImagenFile) {
                    recargarPreservandoTab();
                    return;
                }
                const fd = new FormData();
                fd.append('pk', data.pk);
                fd.append('imagen', slideImagenFile);
                pedir(urlsSlide.imagen, {
                    method: 'POST',
                    headers: { 'X-CSRFToken': csrfSlide() },
                    body: fd,
                })
                .then(r => r.json())
                .then(function (dataImg) {
                    if (dataImg.error) {
                        msg.style.color = '#e11d48';
                        msg.textContent = dataImg.error;
                        return;
                    }
                    recargarPreservandoTab();
                });
            });
        });
    }

    // ── Carteles promocionales de Almacén (hasta 6 en total). En el panel
    //    aparecen agrupados por ubicación, aunque conservan un solo formato. ──
    const formBanner = document.getElementById('formBanner');
    if (formBanner) {
        const csrfBanner = () => formBanner.querySelector('[name=csrfmiddlewaretoken]').value;
        const urlsBanner = window.CONFIG_BANNERS_URLS || {};
        const modalBannerEl = document.getElementById('bannerModal');
        const modalBanner = window.bootstrap ? new bootstrap.Modal(modalBannerEl) : null;
        const colorFondoDefault = document.getElementById('bannerColorFondo').value;
        let bannerImagenFile = null;
        let bannerTieneImagenGuardada = false;

        function limpiarFormBanner() {
            document.getElementById('bannerPk').value = '';
            document.getElementById('bannerPosicion').value = 'debajo_hero';
            document.getElementById('bannerTitulo').value = '';
            document.getElementById('bannerTexto').value = '';
            document.getElementById('bannerColorFondo').value = colorFondoDefault;
            document.getElementById('bannerCtaTexto').value = '';
            document.getElementById('bannerCtaUrl').value = '';
            document.getElementById('bannerImagenPreviewBox').innerHTML =
                '<span style="font-size:0.6rem; color:var(--text-muted);">Sin imagen</span>';
            document.getElementById('btnQuitarBannerImagen').style.display = 'none';
            document.getElementById('bannerMsg').textContent = '';
            bannerImagenFile = null;
            bannerTieneImagenGuardada = false;
        }

        document.querySelectorAll('.btn-nuevo-banner-almacen').forEach(function (btn) {
            btn.addEventListener('click', function () {
                limpiarFormBanner();
                document.getElementById('bannerPosicion').value = btn.dataset.bannerPosicion;
                document.getElementById('bannerModalLabel').textContent = `Nuevo cartel · ${btn.dataset.bannerEtiqueta}`;
                document.getElementById('bannerModalSubtitle').textContent = `Ubicación fija: ${btn.dataset.bannerEtiqueta}`;
            });
        });

        document.querySelectorAll('.btn-editar-banner').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const row = btn.closest('.banner-row');
                const ubicacion = row.closest('.co-almacen-grupo')
                    .querySelector('.co-almacen-grupo-head .config-row-label').textContent.trim();
                limpiarFormBanner();
                document.getElementById('bannerModalLabel').textContent = `Editar cartel · ${ubicacion}`;
                document.getElementById('bannerModalSubtitle').textContent = `Ubicación fija: ${ubicacion}`;
                document.getElementById('bannerPk').value = row.dataset.pk;
                document.getElementById('bannerPosicion').value = row.dataset.posicion;
                document.getElementById('bannerTitulo').value = row.dataset.titulo;
                document.getElementById('bannerTexto').value = row.dataset.texto;
                document.getElementById('bannerColorFondo').value = row.dataset.colorFondo || colorFondoDefault;
                document.getElementById('bannerCtaTexto').value = row.dataset.ctaTexto;
                document.getElementById('bannerCtaUrl').value = row.dataset.ctaUrl;
                const imgActual = row.querySelector('.config-logo-box img');
                if (imgActual) {
                    document.getElementById('bannerImagenPreviewBox').innerHTML = `<img src="${imgActual.src}" alt="">`;
                    document.getElementById('btnQuitarBannerImagen').style.display = 'inline-block';
                    bannerTieneImagenGuardada = true;
                }
                if (modalBanner) modalBanner.show();
            });
        });

        document.getElementById('inputBannerImagen').addEventListener('change', function () {
            if (!this.files[0]) return;
            bannerImagenFile = this.files[0];
            document.getElementById('bannerImagenPreviewBox').innerHTML =
                `<img src="${URL.createObjectURL(bannerImagenFile)}" alt="">`;
            document.getElementById('btnQuitarBannerImagen').style.display = 'inline-block';
        });

        document.getElementById('btnQuitarBannerImagen').addEventListener('click', function () {
            const pk = document.getElementById('bannerPk').value;
            function quitarLocal() {
                bannerImagenFile = null;
                bannerTieneImagenGuardada = false;
                document.getElementById('bannerImagenPreviewBox').innerHTML =
                    '<span style="font-size:0.6rem; color:var(--text-muted);">Sin imagen</span>';
                document.getElementById('btnQuitarBannerImagen').style.display = 'none';
            }
            if (!bannerTieneImagenGuardada || !pk) { quitarLocal(); return; }
            pedir(urlsBanner.imagen, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfBanner() },
                body: JSON.stringify({ pk: pk }),
            })
            .then(r => r.json())
            .then(function (data) {
                if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                quitarLocal();
            });
        });

        document.getElementById('btnResetBannerColor')?.addEventListener('click', function () {
            document.getElementById('bannerColorFondo').value = colorFondoDefault;
        });

        document.querySelectorAll('.btn-eliminar-banner').forEach(function (btn) {
            btn.addEventListener('click', async function () {
                const row = btn.closest('.banner-row');
                const ok = await KaiConfirm(`¿Seguro que querés eliminar el banner "${row.dataset.titulo}"?`);
                if (!ok) return;
                pedir(urlsBanner.eliminar, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfBanner() },
                    body: JSON.stringify({ pk: row.dataset.pk }),
                })
                .then(r => r.json())
                .then(data => {
                    if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                    recargarPreservandoTab();
                });
            });
        });

        formBanner.addEventListener('submit', function (e) {
            e.preventDefault();
            const msg = document.getElementById('bannerMsg');
            const pk = document.getElementById('bannerPk').value || null;
            pedir(urlsBanner.guardar, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfBanner() },
                body: JSON.stringify({
                    pk: pk,
                    posicion: document.getElementById('bannerPosicion').value,
                    titulo: document.getElementById('bannerTitulo').value,
                    texto: document.getElementById('bannerTexto').value,
                    color_fondo: document.getElementById('bannerColorFondo').value,
                    cta_texto: document.getElementById('bannerCtaTexto').value,
                    cta_url: document.getElementById('bannerCtaUrl').value,
                }),
            })
            .then(r => r.json())
            .then(data => {
                if (data.error) {
                    msg.style.color = '#e11d48';
                    msg.textContent = data.error;
                    return;
                }
                if (!bannerImagenFile) {
                    recargarPreservandoTab();
                    return;
                }
                const fd = new FormData();
                fd.append('pk', data.pk);
                fd.append('imagen', bannerImagenFile);
                pedir(urlsBanner.imagen, {
                    method: 'POST',
                    headers: { 'X-CSRFToken': csrfBanner() },
                    body: fd,
                })
                .then(r => r.json())
                .then(function (dataImg) {
                    if (dataImg.error) {
                        msg.style.color = '#e11d48';
                        msg.textContent = dataImg.error;
                        return;
                    }
                    recargarPreservandoTab();
                });
            });
        });
    }

    // ── Categorías/marcas destacadas (opcional, hasta 16) ──
    const formTile = document.getElementById('formTile');
    if (formTile) {
        const csrfTile = () => formTile.querySelector('[name=csrfmiddlewaretoken]').value;
        const urlsTile = window.CONFIG_TILES_URLS || {};
        const modalTileEl = document.getElementById('tileModal');
        const modalTile = window.bootstrap ? new bootstrap.Modal(modalTileEl) : null;
        let tileImagenFile = null;

        function mostrarFilaTipo() {
            const esCategoria = document.getElementById('tileTipo').value === 'categoria';
            document.getElementById('tileFilaCategoria').style.display = esCategoria ? '' : 'none';
            document.getElementById('tileFilaMarca').style.display = esCategoria ? 'none' : '';
        }

        function limpiarFormTile() {
            document.getElementById('tilePk').value = '';
            document.getElementById('tileTipo').value = 'categoria';
            document.getElementById('tileCategoria').value = '';
            document.getElementById('tileMarca').value = '';
            document.getElementById('tileEtiqueta').value = '';
            document.getElementById('tileImagenPreviewBox').innerHTML =
                '<span style="font-size:0.6rem; color:var(--text-muted);">Sin imagen</span>';
            document.getElementById('tileMsg').textContent = '';
            tileImagenFile = null;
            mostrarFilaTipo();
        }

        document.querySelectorAll('.btn-nuevo-tile-almacen').forEach(function (btn) {
            btn.addEventListener('click', function () {
                limpiarFormTile();
                document.getElementById('tileTipo').value = btn.dataset.tileTipo;
                mostrarFilaTipo();
                document.getElementById('tileModalLabel').textContent =
                    btn.dataset.tileTipo === 'categoria' ? 'Nueva categoría' : 'Nueva marca';
            });
        });

        document.querySelectorAll('.btn-editar-tile').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const row = btn.closest('.tile-row');
                limpiarFormTile();
                document.getElementById('tileModalLabel').textContent =
                    row.dataset.tipo === 'categoria' ? 'Editar categoría' : 'Editar marca';
                document.getElementById('tilePk').value = row.dataset.pk;
                document.getElementById('tileTipo').value = row.dataset.tipo;
                document.getElementById('tileCategoria').value = row.dataset.categoria;
                document.getElementById('tileMarca').value = row.dataset.marca;
                document.getElementById('tileEtiqueta').value = row.dataset.etiqueta;
                mostrarFilaTipo();
                const imgActual = row.querySelector('.config-logo-box img');
                if (imgActual) {
                    document.getElementById('tileImagenPreviewBox').innerHTML = `<img src="${imgActual.src}" alt="">`;
                }
                if (modalTile) modalTile.show();
            });
        });

        document.getElementById('inputTileImagen').addEventListener('change', function () {
            if (!this.files[0]) return;
            tileImagenFile = this.files[0];
            document.getElementById('tileImagenPreviewBox').innerHTML =
                `<img src="${URL.createObjectURL(tileImagenFile)}" alt="">`;
        });

        document.querySelectorAll('.btn-eliminar-tile').forEach(function (btn) {
            btn.addEventListener('click', async function () {
                const row = btn.closest('.tile-row');
                const nombre = row.dataset.etiqueta || row.querySelector('.config-row-label').textContent;
                const ok = await KaiConfirm(`¿Seguro que querés eliminar "${nombre}"?`);
                if (!ok) return;
                pedir(urlsTile.eliminar, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfTile() },
                    body: JSON.stringify({ pk: row.dataset.pk }),
                })
                .then(r => r.json())
                .then(data => {
                    if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                    recargarPreservandoTab();
                });
            });
        });

        formTile.addEventListener('submit', function (e) {
            e.preventDefault();
            const msg = document.getElementById('tileMsg');
            const pk = document.getElementById('tilePk').value || null;
            pedir(urlsTile.guardar, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfTile() },
                body: JSON.stringify({
                    pk: pk,
                    tipo: document.getElementById('tileTipo').value,
                    categoria: document.getElementById('tileCategoria').value,
                    marca: document.getElementById('tileMarca').value,
                    etiqueta: document.getElementById('tileEtiqueta').value,
                }),
            })
            .then(r => r.json())
            .then(data => {
                if (data.error) {
                    msg.style.color = '#e11d48';
                    msg.textContent = data.error;
                    return;
                }
                if (!tileImagenFile) {
                    recargarPreservandoTab();
                    return;
                }
                const fd = new FormData();
                fd.append('pk', data.pk);
                fd.append('imagen', tileImagenFile);
                pedir(urlsTile.imagen, {
                    method: 'POST',
                    headers: { 'X-CSRFToken': csrfTile() },
                    body: fd,
                })
                .then(r => r.json())
                .then(function (dataImg) {
                    if (dataImg.error) {
                        msg.style.color = '#e11d48';
                        msg.textContent = dataImg.error;
                        return;
                    }
                    recargarPreservandoTab();
                });
            });
        });
    }

    // ── Filas de productos de Almacén — hasta tres categorías cuyo contenido
    //    se alimenta automáticamente en la home. ──
    const formGondolaAlmacen = document.getElementById('formGondolaAlmacen');
    if (formGondolaAlmacen) {
        const csrfGondola = () => formGondolaAlmacen.querySelector('[name=csrfmiddlewaretoken]').value;
        const urlsGondola = window.CONFIG_GONDOLAS_ALMACEN_URLS || {};
        const modalGondolaEl = document.getElementById('gondolaAlmacenModal');
        const modalGondola = window.bootstrap ? new bootstrap.Modal(modalGondolaEl) : null;

        function limpiarFormGondolaAlmacen() {
            document.getElementById('gondolaAlmacenPk').value = '';
            document.getElementById('gondolaAlmacenCategoria').value = '';
            document.getElementById('gondolaAlmacenTitulo').value = '';
            document.getElementById('gondolaAlmacenSubtitulo').value = '';
            document.getElementById('gondolaAlmacenMsg').textContent = '';
        }

        document.getElementById('btnNuevaGondolaAlmacen')?.addEventListener('click', function () {
            limpiarFormGondolaAlmacen();
            document.getElementById('gondolaAlmacenModalLabel').textContent = 'Nueva fila de productos';
        });

        document.querySelectorAll('.btn-editar-gondola-almacen').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const row = btn.closest('.gondola-almacen-row');
                limpiarFormGondolaAlmacen();
                document.getElementById('gondolaAlmacenModalLabel').textContent = 'Editar fila de productos';
                document.getElementById('gondolaAlmacenPk').value = row.dataset.pk;
                document.getElementById('gondolaAlmacenCategoria').value = row.dataset.categoria;
                document.getElementById('gondolaAlmacenTitulo').value = row.dataset.titulo;
                document.getElementById('gondolaAlmacenSubtitulo').value = row.dataset.subtitulo;
                if (modalGondola) modalGondola.show();
            });
        });

        document.querySelectorAll('.btn-eliminar-gondola-almacen').forEach(function (btn) {
            btn.addEventListener('click', async function () {
                const row = btn.closest('.gondola-almacen-row');
                const nombre = row.querySelector('.config-row-label').textContent.trim();
                const ok = await KaiConfirm(`¿Seguro que querés eliminar la fila "${nombre}"?`);
                if (!ok) return;
                pedir(urlsGondola.eliminar, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfGondola() },
                    body: JSON.stringify({ pk: row.dataset.pk }),
                })
                .then(r => r.json())
                .then(data => {
                    if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                    recargarPreservandoTab();
                });
            });
        });

        formGondolaAlmacen.addEventListener('submit', function (e) {
            e.preventDefault();
            const msg = document.getElementById('gondolaAlmacenMsg');
            pedir(urlsGondola.guardar, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfGondola() },
                body: JSON.stringify({
                    pk: document.getElementById('gondolaAlmacenPk').value || null,
                    categoria: document.getElementById('gondolaAlmacenCategoria').value,
                    titulo: document.getElementById('gondolaAlmacenTitulo').value,
                    subtitulo: document.getElementById('gondolaAlmacenSubtitulo').value,
                }),
            })
            .then(r => r.json())
            .then(data => {
                if (data.error) {
                    msg.style.color = '#e11d48';
                    msg.textContent = data.error;
                    return;
                }
                recargarPreservandoTab();
            });
        });
    }

    // ── Banners/anuncios de Bento — tres formatos visuales con cupos
    //    independientes. Comparten tabla, pero el editor no los mezcla. ──
    const formBannerBento = document.getElementById('formBannerBento');
    if (formBannerBento) {
        const csrfBannerBento = () => formBannerBento.querySelector('[name=csrfmiddlewaretoken]').value;
        const urlsBannerBento = window.CONFIG_BANNERS_BENTO_URLS || {};
        const modalBannerBentoEl = document.getElementById('bannerBentoModal');
        const modalBannerBento = window.bootstrap ? new bootstrap.Modal(modalBannerBentoEl) : null;
        const colorFondoBentoDefault = document.getElementById('bannerBentoColorFondo').value;
        let bannerBentoImagenFile = null;
        let bannerBentoTieneImagenGuardada = false;
        const posicionesPorFormatoBannerBento = {
            novedades: ['novedades'],
            promos: ['promos_mes'],
            franjas: ['antes_destacados', 'antes_combos'],
        };
        const nombresFormatoBannerBento = {
            novedades: 'Novedades',
            promos: 'Promos del mes',
            franjas: 'Franjas anchas',
        };

        function configurarFormatoBannerBento(formato, posicion) {
            const permitidas = posicionesPorFormatoBannerBento[formato] || posicionesPorFormatoBannerBento.novedades;
            const select = document.getElementById('bannerBentoPosicion');
            Array.from(select.options).forEach(function (option) {
                const visible = permitidas.includes(option.value);
                option.disabled = !visible;
                option.hidden = !visible;
            });
            select.value = permitidas.includes(posicion) ? posicion : permitidas[0];
            document.getElementById('bannerBentoModalSubtitle').textContent =
                `${nombresFormatoBannerBento[formato] || 'Banner'} · imagen o color sólido`;
        }

        function limpiarFormBannerBento() {
            document.getElementById('bannerBentoPk').value = '';
            document.getElementById('bannerBentoPosicion').value = 'novedades';
            document.getElementById('bannerBentoTitulo').value = '';
            document.getElementById('bannerBentoTexto').value = '';
            document.getElementById('bannerBentoColorFondo').value = colorFondoBentoDefault;
            document.getElementById('bannerBentoCtaTexto').value = '';
            document.getElementById('bannerBentoCtaUrl').value = '';
            document.getElementById('bannerBentoImagenPreviewBox').innerHTML =
                '<span style="font-size:0.6rem; color:var(--text-muted);">Sin imagen</span>';
            document.getElementById('btnQuitarBannerBentoImagen').style.display = 'none';
            document.getElementById('bannerBentoMsg').textContent = '';
            bannerBentoImagenFile = null;
            bannerBentoTieneImagenGuardada = false;
        }

        document.querySelectorAll('.btn-nuevo-banner-bento').forEach(function (btn) {
            btn.addEventListener('click', function () {
                limpiarFormBannerBento();
                configurarFormatoBannerBento(btn.dataset.bannerFormato, btn.dataset.bannerPosicion);
                document.getElementById('bannerBentoModalLabel').textContent =
                    `Nuevo banner · ${nombresFormatoBannerBento[btn.dataset.bannerFormato]}`;
            });
        });

        document.querySelectorAll('.btn-editar-banner-bento').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const row = btn.closest('.banner-bento-row');
                limpiarFormBannerBento();
                configurarFormatoBannerBento(row.dataset.formato, row.dataset.posicion);
                document.getElementById('bannerBentoModalLabel').textContent =
                    `Editar banner · ${nombresFormatoBannerBento[row.dataset.formato]}`;
                document.getElementById('bannerBentoPk').value = row.dataset.pk;
                document.getElementById('bannerBentoTitulo').value = row.dataset.titulo;
                document.getElementById('bannerBentoTexto').value = row.dataset.texto;
                document.getElementById('bannerBentoColorFondo').value = row.dataset.colorFondo || colorFondoBentoDefault;
                document.getElementById('bannerBentoCtaTexto').value = row.dataset.ctaTexto;
                document.getElementById('bannerBentoCtaUrl').value = row.dataset.ctaUrl;
                const imgActual = row.querySelector('.config-logo-box img');
                if (imgActual) {
                    document.getElementById('bannerBentoImagenPreviewBox').innerHTML = `<img src="${imgActual.src}" alt="">`;
                    document.getElementById('btnQuitarBannerBentoImagen').style.display = 'inline-block';
                    bannerBentoTieneImagenGuardada = true;
                }
                if (modalBannerBento) modalBannerBento.show();
            });
        });

        document.getElementById('inputBannerBentoImagen').addEventListener('change', function () {
            if (!this.files[0]) return;
            bannerBentoImagenFile = this.files[0];
            document.getElementById('bannerBentoImagenPreviewBox').innerHTML =
                `<img src="${URL.createObjectURL(bannerBentoImagenFile)}" alt="">`;
            document.getElementById('btnQuitarBannerBentoImagen').style.display = 'inline-block';
        });

        document.getElementById('btnQuitarBannerBentoImagen').addEventListener('click', function () {
            const pk = document.getElementById('bannerBentoPk').value;
            function quitarLocal() {
                bannerBentoImagenFile = null;
                bannerBentoTieneImagenGuardada = false;
                document.getElementById('bannerBentoImagenPreviewBox').innerHTML =
                    '<span style="font-size:0.6rem; color:var(--text-muted);">Sin imagen</span>';
                document.getElementById('btnQuitarBannerBentoImagen').style.display = 'none';
            }
            if (!bannerBentoTieneImagenGuardada || !pk) { quitarLocal(); return; }
            pedir(urlsBannerBento.imagen, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfBannerBento() },
                body: JSON.stringify({ pk: pk }),
            })
            .then(r => r.json())
            .then(function (data) {
                if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                quitarLocal();
            });
        });

        document.getElementById('btnResetBannerBentoColor')?.addEventListener('click', function () {
            document.getElementById('bannerBentoColorFondo').value = colorFondoBentoDefault;
        });

        document.querySelectorAll('.btn-eliminar-banner-bento').forEach(function (btn) {
            btn.addEventListener('click', async function () {
                const row = btn.closest('.banner-bento-row');
                const ok = await KaiConfirm(`¿Seguro que querés eliminar el banner "${row.dataset.titulo}"?`);
                if (!ok) return;
                pedir(urlsBannerBento.eliminar, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfBannerBento() },
                    body: JSON.stringify({ pk: row.dataset.pk }),
                })
                .then(r => r.json())
                .then(data => {
                    if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                    recargarPreservandoTab();
                });
            });
        });

        formBannerBento.addEventListener('submit', function (e) {
            e.preventDefault();
            const msg = document.getElementById('bannerBentoMsg');
            const pk = document.getElementById('bannerBentoPk').value || null;
            pedir(urlsBannerBento.guardar, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfBannerBento() },
                body: JSON.stringify({
                    pk: pk,
                    posicion: document.getElementById('bannerBentoPosicion').value,
                    titulo: document.getElementById('bannerBentoTitulo').value,
                    texto: document.getElementById('bannerBentoTexto').value,
                    color_fondo: document.getElementById('bannerBentoColorFondo').value,
                    cta_texto: document.getElementById('bannerBentoCtaTexto').value,
                    cta_url: document.getElementById('bannerBentoCtaUrl').value,
                }),
            })
            .then(r => r.json())
            .then(data => {
                if (data.error) {
                    msg.style.color = '#e11d48';
                    msg.textContent = data.error;
                    return;
                }
                if (!bannerBentoImagenFile) {
                    recargarPreservandoTab();
                    return;
                }
                const fd = new FormData();
                fd.append('pk', data.pk);
                fd.append('imagen', bannerBentoImagenFile);
                pedir(urlsBannerBento.imagen, {
                    method: 'POST',
                    headers: { 'X-CSRFToken': csrfBannerBento() },
                    body: fd,
                })
                .then(r => r.json())
                .then(function (dataImg) {
                    if (dataImg.error) {
                        msg.style.color = '#e11d48';
                        msg.textContent = dataImg.error;
                        return;
                    }
                    recargarPreservandoTab();
                });
            });
        });
    }

    // ── Mensajes de la barra de anuncios (opcional, hasta 5, plantilla "Bento") ──
    const formTicker = document.getElementById('formTicker');
    if (formTicker) {
        const csrfTicker = () => formTicker.querySelector('[name=csrfmiddlewaretoken]').value;
        const urlsTicker = window.CONFIG_TICKER_URLS || {};
        const modalTickerEl = document.getElementById('tickerModal');
        const modalTicker = window.bootstrap ? new bootstrap.Modal(modalTickerEl) : null;

        function limpiarFormTicker() {
            document.getElementById('tickerPk').value = '';
            document.getElementById('tickerTexto').value = '';
            document.getElementById('tickerMsg').textContent = '';
        }

        document.getElementById('btnNuevoTicker')?.addEventListener('click', function () {
            limpiarFormTicker();
            document.getElementById('tickerModalLabel').textContent = 'Nuevo mensaje';
        });

        document.querySelectorAll('.btn-editar-ticker').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const row = btn.closest('.ticker-row');
                limpiarFormTicker();
                document.getElementById('tickerModalLabel').textContent = 'Editar mensaje';
                document.getElementById('tickerPk').value = row.dataset.pk;
                document.getElementById('tickerTexto').value = row.dataset.texto;
                if (modalTicker) modalTicker.show();
            });
        });

        document.querySelectorAll('.btn-eliminar-ticker').forEach(function (btn) {
            btn.addEventListener('click', async function () {
                const row = btn.closest('.ticker-row');
                const ok = await KaiConfirm(`¿Seguro que querés eliminar el mensaje "${row.dataset.texto}"?`);
                if (!ok) return;
                pedir(urlsTicker.eliminar, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfTicker() },
                    body: JSON.stringify({ pk: row.dataset.pk }),
                })
                .then(r => r.json())
                .then(data => {
                    if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                    recargarPreservandoTab();
                });
            });
        });

        formTicker.addEventListener('submit', function (e) {
            e.preventDefault();
            const msg = document.getElementById('tickerMsg');
            const pk = document.getElementById('tickerPk').value || null;
            pedir(urlsTicker.guardar, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfTicker() },
                body: JSON.stringify({ pk: pk, texto: document.getElementById('tickerTexto').value }),
            })
            .then(r => r.json())
            .then(data => {
                if (data.error) {
                    msg.style.color = '#e11d48';
                    msg.textContent = data.error;
                    return;
                }
                recargarPreservandoTab();
            });
        });
    }

    // ── Mensajes de el borde del plato (opcional, hasta 4, plantilla "Ronda") ──
    const formTickerKinetic = document.getElementById('formTickerKinetic');
    if (formTickerKinetic) {
        const csrfTickerKinetic = () => formTickerKinetic.querySelector('[name=csrfmiddlewaretoken]').value;
        const urlsTickerKinetic = window.CONFIG_TICKER_KINETIC_URLS || {};
        const modalTickerKineticEl = document.getElementById('tickerKineticModal');
        const modalTickerKinetic = window.bootstrap ? new bootstrap.Modal(modalTickerKineticEl) : null;

        function limpiarFormTickerKinetic() {
            document.getElementById('tickerKineticPk').value = '';
            document.getElementById('tickerKineticTexto').value = '';
            document.getElementById('tickerKineticMsg').textContent = '';
        }

        document.getElementById('btnNuevoTickerKinetic')?.addEventListener('click', function () {
            limpiarFormTickerKinetic();
            document.getElementById('tickerKineticModalLabel').textContent = 'Nuevo mensaje';
        });

        document.querySelectorAll('.btn-editar-ticker-kinetic').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const row = btn.closest('.ticker-kinetic-row');
                limpiarFormTickerKinetic();
                document.getElementById('tickerKineticModalLabel').textContent = 'Editar mensaje';
                document.getElementById('tickerKineticPk').value = row.dataset.pk;
                document.getElementById('tickerKineticTexto').value = row.dataset.texto;
                if (modalTickerKinetic) modalTickerKinetic.show();
            });
        });

        document.querySelectorAll('.btn-eliminar-ticker-kinetic').forEach(function (btn) {
            btn.addEventListener('click', async function () {
                const row = btn.closest('.ticker-kinetic-row');
                const ok = await KaiConfirm(`¿Seguro que querés eliminar el mensaje "${row.dataset.texto}"?`);
                if (!ok) return;
                pedir(urlsTickerKinetic.eliminar, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfTickerKinetic() },
                    body: JSON.stringify({ pk: row.dataset.pk }),
                })
                .then(r => r.json())
                .then(data => {
                    if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                    recargarPreservandoTab();
                });
            });
        });

        formTickerKinetic.addEventListener('submit', function (e) {
            e.preventDefault();
            const msg = document.getElementById('tickerKineticMsg');
            const pk = document.getElementById('tickerKineticPk').value || null;
            pedir(urlsTickerKinetic.guardar, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfTickerKinetic() },
                body: JSON.stringify({ pk: pk, texto: document.getElementById('tickerKineticTexto').value }),
            })
            .then(r => r.json())
            .then(data => {
                if (data.error) {
                    msg.style.color = '#e11d48';
                    msg.textContent = data.error;
                    return;
                }
                recargarPreservandoTab();
            });
        });
    }

    // ── Banners de Kinetic (opcional, hasta 3) — tabla propia, rail único
    //    (sin 'posicion', a diferencia de Bento) — mismo patrón que formBannerBento. ──
    const formBannerKinetic = document.getElementById('formBannerKinetic');
    if (formBannerKinetic) {
        const csrfBannerKinetic = () => formBannerKinetic.querySelector('[name=csrfmiddlewaretoken]').value;
        const urlsBannerKinetic = window.CONFIG_BANNERS_KINETIC_URLS || {};
        const modalBannerKineticEl = document.getElementById('bannerKineticModal');
        const modalBannerKinetic = window.bootstrap ? new bootstrap.Modal(modalBannerKineticEl) : null;
        const colorFondoKineticBannerDefault = document.getElementById('bannerKineticColorFondo').value;
        let bannerKineticImagenFile = null;
        let bannerKineticTieneImagenGuardada = false;
        let bannerKineticColorElegido = false;          // sin elegir, el banner usa los colores de marca
        document.getElementById('bannerKineticColorFondo').addEventListener('input', function () { bannerKineticColorElegido = true; });

        function limpiarFormBannerKinetic() {
            document.getElementById('bannerKineticPk').value = '';
            document.getElementById('bannerKineticTitulo').value = '';
            document.getElementById('bannerKineticTexto').value = '';
            document.getElementById('bannerKineticColorFondo').value = colorFondoKineticBannerDefault;
            bannerKineticColorElegido = false;
            document.getElementById('bannerKineticCtaTexto').value = '';
            document.getElementById('bannerKineticCtaUrl').value = '';
            document.getElementById('bannerKineticImagenPreviewBox').innerHTML =
                '<span style="font-size:0.6rem; color:var(--text-muted);">Sin imagen</span>';
            document.getElementById('btnQuitarBannerKineticImagen').style.display = 'none';
            document.getElementById('bannerKineticMsg').textContent = '';
            bannerKineticImagenFile = null;
            bannerKineticTieneImagenGuardada = false;
        }

        document.getElementById('btnNuevoBannerKinetic')?.addEventListener('click', function () {
            limpiarFormBannerKinetic();
            document.getElementById('bannerKineticModalLabel').textContent = 'Nuevo banner';
        });

        document.querySelectorAll('.btn-editar-banner-kinetic').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const row = btn.closest('.banner-kinetic-row');
                limpiarFormBannerKinetic();
                document.getElementById('bannerKineticModalLabel').textContent = 'Editar banner';
                document.getElementById('bannerKineticPk').value = row.dataset.pk;
                document.getElementById('bannerKineticTitulo').value = row.dataset.titulo;
                document.getElementById('bannerKineticTexto').value = row.dataset.texto;
                document.getElementById('bannerKineticColorFondo').value = row.dataset.colorFondo || colorFondoKineticBannerDefault;
                bannerKineticColorElegido = !!row.dataset.colorFondo;
                document.getElementById('bannerKineticCtaTexto').value = row.dataset.ctaTexto;
                document.getElementById('bannerKineticCtaUrl').value = row.dataset.ctaUrl;
                const imgActual = row.querySelector('.config-logo-box img');
                if (imgActual) {
                    document.getElementById('bannerKineticImagenPreviewBox').innerHTML = `<img src="${imgActual.src}" alt="">`;
                    document.getElementById('btnQuitarBannerKineticImagen').style.display = 'inline-block';
                    bannerKineticTieneImagenGuardada = true;
                }
                if (modalBannerKinetic) modalBannerKinetic.show();
            });
        });

        document.getElementById('inputBannerKineticImagen').addEventListener('change', function () {
            if (!this.files[0]) return;
            bannerKineticImagenFile = this.files[0];
            document.getElementById('bannerKineticImagenPreviewBox').innerHTML =
                `<img src="${URL.createObjectURL(bannerKineticImagenFile)}" alt="">`;
            document.getElementById('btnQuitarBannerKineticImagen').style.display = 'inline-block';
        });

        document.getElementById('btnQuitarBannerKineticImagen').addEventListener('click', function () {
            const pk = document.getElementById('bannerKineticPk').value;
            function quitarLocal() {
                bannerKineticImagenFile = null;
                bannerKineticTieneImagenGuardada = false;
                document.getElementById('bannerKineticImagenPreviewBox').innerHTML =
                    '<span style="font-size:0.6rem; color:var(--text-muted);">Sin imagen</span>';
                document.getElementById('btnQuitarBannerKineticImagen').style.display = 'none';
            }
            if (!bannerKineticTieneImagenGuardada || !pk) { quitarLocal(); return; }
            pedir(urlsBannerKinetic.imagen, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfBannerKinetic() },
                body: JSON.stringify({ pk: pk }),
            })
            .then(r => r.json())
            .then(function (data) {
                if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                quitarLocal();
            });
        });

        document.getElementById('btnResetBannerKineticColor')?.addEventListener('click', function () {
            document.getElementById('bannerKineticColorFondo').value = colorFondoKineticBannerDefault;
            bannerKineticColorElegido = false;
        });

        document.querySelectorAll('.btn-eliminar-banner-kinetic').forEach(function (btn) {
            btn.addEventListener('click', async function () {
                const row = btn.closest('.banner-kinetic-row');
                const ok = await KaiConfirm(`¿Seguro que querés eliminar el banner "${row.dataset.titulo || 'sin título'}"?`);
                if (!ok) return;
                pedir(urlsBannerKinetic.eliminar, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfBannerKinetic() },
                    body: JSON.stringify({ pk: row.dataset.pk }),
                })
                .then(r => r.json())
                .then(data => {
                    if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                    recargarPreservandoTab();
                });
            });
        });

        formBannerKinetic.addEventListener('submit', function (e) {
            e.preventDefault();
            const msg = document.getElementById('bannerKineticMsg');
            const pk = document.getElementById('bannerKineticPk').value || null;
            pedir(urlsBannerKinetic.guardar, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfBannerKinetic() },
                body: JSON.stringify({
                    pk: pk,
                    titulo: document.getElementById('bannerKineticTitulo').value,
                    texto: document.getElementById('bannerKineticTexto').value,
                    color_fondo: bannerKineticColorElegido ? document.getElementById('bannerKineticColorFondo').value : '',
                    cta_texto: document.getElementById('bannerKineticCtaTexto').value,
                    cta_url: document.getElementById('bannerKineticCtaUrl').value,
                }),
            })
            .then(r => r.json())
            .then(data => {
                if (data.error) {
                    msg.style.color = '#e11d48';
                    msg.textContent = data.error;
                    return;
                }
                if (!bannerKineticImagenFile) {
                    recargarPreservandoTab();
                    return;
                }
                const fd = new FormData();
                fd.append('pk', data.pk);
                fd.append('imagen', bannerKineticImagenFile);
                pedir(urlsBannerKinetic.imagen, {
                    method: 'POST',
                    headers: { 'X-CSRFToken': csrfBannerKinetic() },
                    body: fd,
                })
                .then(r => r.json())
                .then(function (dataImg) {
                    if (dataImg.error) {
                        msg.style.color = '#e11d48';
                        msg.textContent = dataImg.error;
                        return;
                    }
                    recargarPreservandoTab();
                });
            });
        });
    }

    // ── Marcas — logos (opcional, hasta 20, plantilla "Bento") ──
    const formMarca = document.getElementById('formMarca');
    if (formMarca) {
        const csrfMarca = () => formMarca.querySelector('[name=csrfmiddlewaretoken]').value;
        const urlsMarca = window.CONFIG_MARCAS_URLS || {};
        const modalMarcaEl = document.getElementById('marcaModal');
        const modalMarca = window.bootstrap ? new bootstrap.Modal(modalMarcaEl) : null;
        let marcaLogoFile = null;

        function limpiarFormMarca() {
            document.getElementById('marcaPk').value = '';
            document.getElementById('marcaNombre').value = '';
            document.getElementById('marcaLogoPreviewBox').innerHTML =
                '<span style="font-size:0.6rem; color:var(--text-muted);">Sin logo</span>';
            document.getElementById('marcaMsg').textContent = '';
            marcaLogoFile = null;
        }

        document.getElementById('btnNuevaMarca')?.addEventListener('click', function () {
            limpiarFormMarca();
            document.getElementById('marcaModalLabel').textContent = 'Nueva marca';
        });

        document.querySelectorAll('.btn-editar-marca').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const row = btn.closest('.marca-row');
                limpiarFormMarca();
                document.getElementById('marcaModalLabel').textContent = 'Editar marca';
                document.getElementById('marcaPk').value = row.dataset.pk;
                document.getElementById('marcaNombre').value = row.dataset.nombre;
                const imgActual = row.querySelector('.config-logo-box img');
                if (imgActual) {
                    document.getElementById('marcaLogoPreviewBox').innerHTML = `<img src="${imgActual.src}" alt="">`;
                }
                if (modalMarca) modalMarca.show();
            });
        });

        document.getElementById('inputMarcaLogo').addEventListener('change', function () {
            if (!this.files[0]) return;
            marcaLogoFile = this.files[0];
            document.getElementById('marcaLogoPreviewBox').innerHTML =
                `<img src="${URL.createObjectURL(marcaLogoFile)}" alt="">`;
        });

        document.querySelectorAll('.btn-eliminar-marca').forEach(function (btn) {
            btn.addEventListener('click', async function () {
                const row = btn.closest('.marca-row');
                const ok = await KaiConfirm(`¿Seguro que querés eliminar "${row.dataset.nombre}"?`);
                if (!ok) return;
                pedir(urlsMarca.eliminar, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfMarca() },
                    body: JSON.stringify({ pk: row.dataset.pk }),
                })
                .then(r => r.json())
                .then(data => {
                    if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                    recargarPreservandoTab();
                });
            });
        });

        formMarca.addEventListener('submit', function (e) {
            e.preventDefault();
            const msg = document.getElementById('marcaMsg');
            const pk = document.getElementById('marcaPk').value || null;
            pedir(urlsMarca.guardar, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfMarca() },
                body: JSON.stringify({ pk: pk, nombre: document.getElementById('marcaNombre').value }),
            })
            .then(r => r.json())
            .then(data => {
                if (data.error) {
                    msg.style.color = '#e11d48';
                    msg.textContent = data.error;
                    return;
                }
                if (!marcaLogoFile) {
                    recargarPreservandoTab();
                    return;
                }
                const fd = new FormData();
                fd.append('pk', data.pk);
                fd.append('imagen', marcaLogoFile);
                pedir(urlsMarca.imagen, {
                    method: 'POST',
                    headers: { 'X-CSRFToken': csrfMarca() },
                    body: fd,
                })
                .then(r => r.json())
                .then(function (dataImg) {
                    if (dataImg.error) {
                        msg.style.color = '#e11d48';
                        msg.textContent = dataImg.error;
                        return;
                    }
                    recargarPreservandoTab();
                });
            });
        });
    }

    // Extras exclusivos de Kinetic: bitacora operativa y base de consultas.
    // Ambos comparten el flujo simple JSON, pero mantienen formularios y
    // endpoints separados para que cada modulo pueda evolucionar por su lado.
    const formBitacoraKinetic = document.getElementById('formBitacoraKinetic');
    if (formBitacoraKinetic) {
        const modalEl = document.getElementById('bitacoraKineticModal');
        const modal = window.bootstrap ? new bootstrap.Modal(modalEl) : null;
        const urlsBitacora = window.CONFIG_BITACORA_KINETIC_URLS || {};
        const csrfBitacora = () => formBitacoraKinetic.querySelector('[name=csrfmiddlewaretoken]').value;
        const campo = id => document.getElementById(id);

        function limpiarBitacora() {
            ['Pk', 'Codigo', 'Titulo', 'Texto', 'EnlaceTexto', 'Url'].forEach(s => { campo('bitacoraKinetic' + s).value = ''; });
            campo('bitacoraKineticOrden').value = '0';
            campo('bitacoraKineticMsg').textContent = '';
        }
        campo('btnNuevaBitacoraKinetic')?.addEventListener('click', function () {
            limpiarBitacora();
            campo('bitacoraKineticModalLabel').textContent = 'Nueva entrada';
        });
        document.querySelectorAll('.btn-editar-bitacora-kinetic').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const row = btn.closest('.bitacora-kinetic-row');
                limpiarBitacora();
                campo('bitacoraKineticModalLabel').textContent = 'Editar entrada';
                campo('bitacoraKineticPk').value = row.dataset.pk || '';
                campo('bitacoraKineticCodigo').value = row.dataset.codigo || '';
                campo('bitacoraKineticTitulo').value = row.dataset.titulo || '';
                campo('bitacoraKineticTexto').value = row.dataset.texto || '';
                campo('bitacoraKineticEnlaceTexto').value = row.dataset.enlaceTexto || '';
                campo('bitacoraKineticUrl').value = row.dataset.url || '';
                campo('bitacoraKineticOrden').value = row.dataset.orden || '0';
                if (modal) modal.show();
            });
        });
        document.querySelectorAll('.btn-eliminar-bitacora-kinetic').forEach(function (btn) {
            btn.addEventListener('click', async function () {
                const row = btn.closest('.bitacora-kinetic-row');
                if (!await KaiConfirm(`¿Eliminar la entrada "${row.dataset.titulo}"?`)) return;
                const response = await pedir(urlsBitacora.eliminar, {
                    method: 'POST', headers: {'Content-Type':'application/json', 'X-CSRFToken':csrfBitacora()},
                    body: JSON.stringify({pk: row.dataset.pk}),
                });
                const data = await response.json();
                if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                recargarPreservandoTab();
            });
        });
        formBitacoraKinetic.addEventListener('submit', async function (e) {
            e.preventDefault();
            const response = await pedir(urlsBitacora.guardar, {
                method: 'POST', headers: {'Content-Type':'application/json', 'X-CSRFToken':csrfBitacora()},
                body: JSON.stringify({
                    pk: campo('bitacoraKineticPk').value || null,
                    codigo: campo('bitacoraKineticCodigo').value,
                    titulo: campo('bitacoraKineticTitulo').value,
                    texto: campo('bitacoraKineticTexto').value,
                    enlace_texto: campo('bitacoraKineticEnlaceTexto').value,
                    url: campo('bitacoraKineticUrl').value,
                    orden: campo('bitacoraKineticOrden').value,
                }),
            });
            const data = await response.json();
            if (data.error) { campo('bitacoraKineticMsg').style.color = '#e11d48'; campo('bitacoraKineticMsg').textContent = data.error; return; }
            recargarPreservandoTab();
        });
    }

    const formConsultaKinetic = document.getElementById('formConsultaKinetic');
    if (formConsultaKinetic) {
        const modalEl = document.getElementById('consultaKineticModal');
        const modal = window.bootstrap ? new bootstrap.Modal(modalEl) : null;
        const urlsConsultas = window.CONFIG_CONSULTAS_KINETIC_URLS || {};
        const csrfConsulta = () => formConsultaKinetic.querySelector('[name=csrfmiddlewaretoken]').value;
        const campo = id => document.getElementById(id);

        function limpiarConsulta() {
            campo('consultaKineticPk').value = '';
            campo('consultaKineticPregunta').value = '';
            campo('consultaKineticRespuesta').value = '';
            campo('consultaKineticOrden').value = '0';
            campo('consultaKineticMsg').textContent = '';
        }
        campo('btnNuevaConsultaKinetic')?.addEventListener('click', function () {
            limpiarConsulta();
            campo('consultaKineticModalLabel').textContent = 'Nueva consulta';
        });
        document.querySelectorAll('.btn-editar-consulta-kinetic').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const row = btn.closest('.consulta-kinetic-row');
                limpiarConsulta();
                campo('consultaKineticModalLabel').textContent = 'Editar consulta';
                campo('consultaKineticPk').value = row.dataset.pk || '';
                campo('consultaKineticPregunta').value = row.dataset.pregunta || '';
                campo('consultaKineticRespuesta').value = row.dataset.respuesta || '';
                campo('consultaKineticOrden').value = row.dataset.orden || '0';
                if (modal) modal.show();
            });
        });
        document.querySelectorAll('.btn-eliminar-consulta-kinetic').forEach(function (btn) {
            btn.addEventListener('click', async function () {
                const row = btn.closest('.consulta-kinetic-row');
                if (!await KaiConfirm(`¿Eliminar la consulta "${row.dataset.pregunta}"?`)) return;
                const response = await pedir(urlsConsultas.eliminar, {
                    method: 'POST', headers: {'Content-Type':'application/json', 'X-CSRFToken':csrfConsulta()},
                    body: JSON.stringify({pk: row.dataset.pk}),
                });
                const data = await response.json();
                if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                recargarPreservandoTab();
            });
        });
        formConsultaKinetic.addEventListener('submit', async function (e) {
            e.preventDefault();
            const response = await pedir(urlsConsultas.guardar, {
                method: 'POST', headers: {'Content-Type':'application/json', 'X-CSRFToken':csrfConsulta()},
                body: JSON.stringify({
                    pk: campo('consultaKineticPk').value || null,
                    pregunta: campo('consultaKineticPregunta').value,
                    respuesta: campo('consultaKineticRespuesta').value,
                    orden: campo('consultaKineticOrden').value,
                }),
            });
            const data = await response.json();
            if (data.error) { campo('consultaKineticMsg').style.color = '#e11d48'; campo('consultaKineticMsg').textContent = data.error; return; }
            recargarPreservandoTab();
        });
    }

    // Accesos con foto a una categoría o producto: los espacios de Atrio y
    // las colecciones de Imprenta. El mismo formulario, con otros ids y otras rutas.
    function initSeleccionesVisuales(Nombre, clase, urlsSeleccion, textos) {
        const nombre = Nombre[0].toLowerCase() + Nombre.slice(1);
        const formSeleccion = document.getElementById('form' + Nombre);
        if (!formSeleccion) return;
        const modalEl = document.getElementById(nombre + 'Modal');
        const modal = window.bootstrap ? new bootstrap.Modal(modalEl) : null;
        const csrfSeleccion = () => formSeleccion.querySelector('[name=csrfmiddlewaretoken]').value;
        const campo = id => document.getElementById(id);
        let archivoSeleccion = null;
        let tieneImagenSeleccion = false;

        function alternarDestino() {
            const esCategoria = campo(nombre + 'Tipo').value === 'categoria';
            campo(nombre + 'FilaCategoria').style.display = esCategoria ? '' : 'none';
            campo(nombre + 'FilaProducto').style.display = esCategoria ? 'none' : '';
        }
        function limpiarSeleccion() {
            campo(nombre + 'Pk').value = '';
            campo(nombre + 'Tipo').value = 'categoria';
            campo(nombre + 'Categoria').value = '';
            campo(nombre + 'Producto').value = '';
            if (campo(nombre + 'Etiqueta')) campo(nombre + 'Etiqueta').value = '';
            campo(nombre + 'Titulo').value = '';
            campo(nombre + 'Texto').value = '';
            campo(nombre + 'Orden').value = '0';
            campo(nombre + 'Msg').textContent = '';
            campo(nombre + 'ImagenPreviewBox').innerHTML = '<span style="font-size:.6rem;color:var(--text-muted);">Automática</span>';
            campo('btnQuitar' + Nombre + 'Imagen').style.display = 'none';
            archivoSeleccion = null;
            tieneImagenSeleccion = false;
            alternarDestino();
        }
        campo(nombre + 'Tipo').addEventListener('change', alternarDestino);
        campo('btnNueva' + Nombre)?.addEventListener('click', function () {
            limpiarSeleccion();
            campo(nombre + 'ModalLabel').textContent = textos.nueva;
        });
        document.querySelectorAll('.btn-editar-' + clase).forEach(function (btn) {
            btn.addEventListener('click', function () {
                const row = btn.closest('.' + clase + '-row');
                limpiarSeleccion();
                campo(nombre + 'ModalLabel').textContent = textos.editar;
                campo(nombre + 'Pk').value = row.dataset.pk || '';
                campo(nombre + 'Tipo').value = row.dataset.tipo || 'categoria';
                campo(nombre + 'Categoria').value = row.dataset.categoria || '';
                campo(nombre + 'Producto').value = row.dataset.producto || '';
                if (campo(nombre + 'Etiqueta')) campo(nombre + 'Etiqueta').value = row.dataset.etiqueta || '';
                campo(nombre + 'Titulo').value = row.dataset.titulo || '';
                campo(nombre + 'Texto').value = row.dataset.texto || '';
                campo(nombre + 'Orden').value = row.dataset.orden || '0';
                const img = row.querySelector('.config-logo-box img');
                if (img) {
                    campo(nombre + 'ImagenPreviewBox').innerHTML = `<img src="${img.src}" alt="">`;
                    campo('btnQuitar' + Nombre + 'Imagen').style.display = '';
                    tieneImagenSeleccion = true;
                }
                alternarDestino();
                if (modal) modal.show();
            });
        });
        campo('input' + Nombre + 'Imagen').addEventListener('change', function () {
            if (!this.files || !this.files[0]) return;
            archivoSeleccion = this.files[0];
            campo(nombre + 'ImagenPreviewBox').innerHTML = `<img src="${URL.createObjectURL(archivoSeleccion)}" alt="">`;
            campo('btnQuitar' + Nombre + 'Imagen').style.display = '';
        });
        campo('btnQuitar' + Nombre + 'Imagen').addEventListener('click', async function () {
            const pk = campo(nombre + 'Pk').value;
            if (tieneImagenSeleccion && pk) {
                const response = await pedir(urlsSeleccion.imagen, {
                    method: 'DELETE', headers: {'Content-Type':'application/json', 'X-CSRFToken':csrfSeleccion()},
                    body: JSON.stringify({pk: pk}),
                });
                const data = await response.json();
                if (data.error) { KaiToast.show(data.error, 'danger'); return; }
            }
            archivoSeleccion = null;
            tieneImagenSeleccion = false;
            campo('input' + Nombre + 'Imagen').value = '';
            campo(nombre + 'ImagenPreviewBox').innerHTML = '<span style="font-size:.6rem;color:var(--text-muted);">Automática</span>';
            this.style.display = 'none';
        });
        document.querySelectorAll('.btn-eliminar-' + clase).forEach(function (btn) {
            btn.addEventListener('click', async function () {
                const row = btn.closest('.' + clase + '-row');
                if (!await KaiConfirm(textos.eliminar)) return;
                const response = await pedir(urlsSeleccion.eliminar, {
                    method: 'POST', headers: {'Content-Type':'application/json', 'X-CSRFToken':csrfSeleccion()},
                    body: JSON.stringify({pk: row.dataset.pk}),
                });
                const data = await response.json();
                if (data.error) { KaiToast.show(data.error, 'danger'); return; }
                recargarPreservandoTab();
            });
        });
        formSeleccion.addEventListener('submit', async function (event) {
            event.preventDefault();
            const response = await pedir(urlsSeleccion.guardar, {
                method: 'POST', headers: {'Content-Type':'application/json', 'X-CSRFToken':csrfSeleccion()},
                body: JSON.stringify({
                    pk: campo(nombre + 'Pk').value || null,
                    tipo: campo(nombre + 'Tipo').value,
                    categoria: campo(nombre + 'Categoria').value || null,
                    producto: campo(nombre + 'Producto').value || null,
                    etiqueta: campo(nombre + 'Etiqueta')?.value || '',
                    titulo: campo(nombre + 'Titulo').value,
                    texto: campo(nombre + 'Texto').value,
                    orden: campo(nombre + 'Orden').value,
                }),
            });
            const data = await response.json();
            if (data.error) { campo(nombre + 'Msg').style.color = '#e11d48'; campo(nombre + 'Msg').textContent = data.error; return; }
            if (archivoSeleccion) {
                const fd = new FormData();
                fd.append('pk', data.pk);
                fd.append('imagen', archivoSeleccion);
                const upload = await pedir(urlsSeleccion.imagen, { method:'POST', headers:{'X-CSRFToken':csrfSeleccion()}, body:fd });
                const uploadData = await upload.json();
                if (uploadData.error) { campo(nombre + 'Msg').style.color = '#e11d48'; campo(nombre + 'Msg').textContent = uploadData.error; return; }
            }
            recargarPreservandoTab();
        });
    }
    initSeleccionesVisuales('SeleccionEditorial', 'seleccion-editorial', window.CONFIG_SELECCIONES_EDITORIAL_URLS || {},
        { nueva: 'Nuevo espacio', editar: 'Editar espacio', eliminar: '¿Eliminar este espacio del recorrido?' });
    initSeleccionesVisuales('ColeccionImprenta', 'coleccion-imprenta', window.CONFIG_COLECCIONES_IMPRENTA_URLS || {},
        { nueva: 'Nueva colección', editar: 'Editar colección', eliminar: '¿Eliminar esta colección?' });

});
