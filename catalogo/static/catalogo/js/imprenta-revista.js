/* Revista 3D de la portada (three.js, ver vendor/three-revista-*.min.js).
   Recibe las funciones que dibujan cada página en un lienzo: la tapa y cuatro o
   seis páginas más (retiro de tapa, frente y dorso de cada hoja y la que queda a
   la derecha). Se prepara de
   a pasos para no trabar la página; hasta terminar queda la tapa plana. El avance
   lo marca el desplazamiento normal; solo dibuja cuando algo se mueve. */
window.ImprentaRevista = function (portada, paginas, tintas, apilada) {
    'use strict';
    var T = window.THREE;
    var lienzo = document.getElementById('imLienzo'), texto = portada.querySelector('.im-portada-texto');
    var fijo = lienzo.parentNode, marca = document.getElementById('kcHeroVisual'), pagina = portada.querySelector('.im-portada-hoja');
    var chico = window.innerWidth <= 720;
    var ALTO = 1.3, GROSOR = 0.045, CAMPO = 26 * Math.PI / 180;
    var COLS = 30, FILAS = 12;

    var render = new T.WebGLRenderer({ canvas: lienzo, antialias: true, alpha: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
    render.setPixelRatio(Math.min(window.devicePixelRatio || 1, chico ? 1.75 : 2));
    render.toneMapping = T.NoToneMapping;      // las tintas tienen que ser exactamente las del negocio
    render.outputColorSpace = T.SRGBColorSpace;
    render.shadowMap.enabled = true;
    render.shadowMap.type = T.PCFSoftShadowMap;

    var escena = new T.Scene(), camara = new T.PerspectiveCamera(26, 1, 0.05, 40);
    var LUZ = 1.5;
    var sol = new T.DirectionalLight(0xffffff, LUZ);
    sol.position.set(-1.6, 2.1, 3.4);
    sol.castShadow = true;
    sol.shadow.mapSize.set(chico ? 1024 : 2048, chico ? 1024 : 2048);
    sol.shadow.camera.left = sol.shadow.camera.bottom = -1.7;
    sol.shadow.camera.right = sol.shadow.camera.top = 1.7;
    sol.shadow.camera.near = 0.5;
    sol.shadow.camera.far = 9;
    sol.shadow.radius = 7;
    sol.shadow.bias = -0.0006;
    sol.shadow.normalBias = 0.012;
    escena.add(sol);
    // Una hoja plana de frente recibe exactamente 1: ambiente + sol · coseno = π
    var coseno = 3.4 / Math.sqrt(1.6 * 1.6 + 2.1 * 2.1 + 3.4 * 3.4);
    escena.add(new T.AmbientLight(0xffffff, Math.PI - LUZ * coseno));

    var pendientes = [];      // páginas por dibujar y subir a la placa
    function textura(c, espejo) {
        var pagina = typeof c === 'function', t = new T.CanvasTexture(pagina ? undefined : c);
        if (pagina) pendientes.push(function () { t.image = c(); t.needsUpdate = true; render.initTexture(t); });
        t.colorSpace = T.SRGBColorSpace;
        t.anisotropy = Math.min(8, render.capabilities.getMaxAnisotropy());
        if (espejo) { t.wrapS = T.RepeatWrapping; t.repeat.x = -1; t.offset.x = 1; }
        return t;
    }

    var libro = new T.Group();
    escena.add(libro);

    // Pila de hojas, con los cantos dibujados
    var canto = document.createElement('canvas');
    canto.width = 8;
    canto.height = 64;
    var cx = canto.getContext('2d');
    cx.fillStyle = tintas.papel;
    cx.fillRect(0, 0, 8, 64);
    cx.fillStyle = 'rgba(0,0,0,.16)';
    for (var i = 0; i < 64; i += 5) cx.fillRect(0, i, 8, 1.6);
    var lado = new T.MeshLambertMaterial({ map: textura(canto) });
    var blanco = new T.MeshLambertMaterial({ color: new T.Color(tintas.papel) });
    var pila = new T.Mesh(new T.BoxGeometry(0.985, ALTO * 0.985, GROSOR), [lado, blanco, lado, lado, new T.MeshLambertMaterial({ map: textura(paginas[paginas.length - 1]) }), blanco]);
    pila.position.set(0.4925, 0, -GROSOR / 2);
    pila.castShadow = pila.receiveShadow = true;
    libro.add(pila);

    var mesa = new T.Mesh(new T.PlaneGeometry(14, 14), new T.ShadowMaterial({ color: new T.Color(tintas.t2).multiplyScalar(0.2), opacity: 0.45, transparent: true }));
    mesa.position.z = -GROSOR - 0.002;
    mesa.receiveShadow = true;
    libro.add(mesa);

    /* Una hoja que se dobla: cada tramo tiene su propio ángulo, así el borde
       libre se levanta primero y el lomo lo sigue, como una hoja de verdad. */
    function Hoja(frente, dorso, rigidez, cerrada, lomo, abierta) {
        var n = (COLS + 1) * (FILAS + 1), pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), caras = [];
        for (var f = 0; f <= FILAS; f++) for (var c = 0; c <= COLS; c++) {
            var k = f * (COLS + 1) + c;
            uv[k * 2] = c / COLS;
            uv[k * 2 + 1] = f / FILAS;
            if (f < FILAS && c < COLS) caras.push(k, k + 1, k + COLS + 2, k, k + COLS + 2, k + COLS + 1);
        }
        var g = new T.BufferGeometry();
        g.setAttribute('position', new T.BufferAttribute(pos, 3));
        g.setAttribute('uv', new T.BufferAttribute(uv, 2));
        g.setIndex(caras);
        var a = new T.Mesh(g, new T.MeshLambertMaterial({ map: textura(frente), side: T.FrontSide, shadowSide: T.BackSide }));
        var b = new T.Mesh(g, new T.MeshLambertMaterial({ map: textura(dorso, true), side: T.BackSide, shadowSide: T.BackSide }));
        a.castShadow = a.receiveShadow = b.receiveShadow = true;
        a.frustumCulled = b.frustumCulled = false;
        libro.add(a, b);
        this.doblar = function (p) {
            var baja = suave(0.5, 1, p);   // al quedar abierta, la hoja se apoya en la mesa
            for (var f = 0; f <= FILAS; f++) {
                var v = f / FILAS, pf = p + (0.5 - v) * 0.16 * Math.sin(Math.PI * p), x = 0, z = 0;
                for (var c = 0; c <= COLS; c++) {
                    var u = c / COLS, k = (f * (COLS + 1) + c) * 3;
                    if (c) {
                        var t = Math.min(1, Math.max(0, pf * (1 + rigidez) - rigidez * (1 - (u - 0.5 / COLS))));
                        var ang = Math.PI * t * t * (3 - 2 * t);
                        x += Math.cos(ang) / COLS;
                        z += Math.sin(ang) / COLS;
                    }
                    pos[k] = x;
                    pos[k + 1] = (v - 0.5) * ALTO;
                    pos[k + 2] = z + cerrada + (lomo + (abierta - lomo) * Math.min(1, u * 5) - cerrada) * baja;
                }
            }
            g.attributes.position.needsUpdate = true;
            g.computeVertexNormals();
        };
    }
    // La tapa y una o dos hojas, de arriba hacia abajo. Se dan vuelta una atrás de otra, apenas encimadas.
    var sueltas = (paginas.length - 3) / 2, hojas = [new Hoja(paginas[0], paginas[1], 0.35, 0.004 + sueltas * 0.003, -0.006, -GROSOR + 0.003)];
    for (var h = 0; h < sueltas; h++) hojas.push(new Hoja(paginas[h * 2 + 2], paginas[h * 2 + 3], 0.75, (sueltas - h) * 0.003, (sueltas - h) * 0.003, -GROSOR + 0.011 + h * 0.005));
    var DURA = 0.89 / (1 + 0.67 * sueltas);

    /* Encuadre: cerrada, la revista ocupa el lugar exacto de la tapa plana. */
    var vw, vh, cerrado, abiertoAlto, abiertoY;
    var tan = Math.tan(CAMPO / 2);
    function medir() {
        vw = fijo.clientWidth;
        vh = fijo.clientHeight;
        render.setSize(vw, vh, false);
        camara.aspect = vw / vh;
        camara.updateProjectionMatrix();
        var base = pagina.getBoundingClientRect(), r = marca.getBoundingClientRect();
        cerrado = { x: r.left + r.width / 2 - vw / 2, y: (r.top - base.top) + r.height / 2 - vh / 2, alto: r.height };
        // Abierta se ven siempre las dos páginas enteras. En una columna ocupa el
        // lugar de la tapa (el título y el botón quedan a la vista); si no, toda la pantalla.
        abiertoY = apilada ? cerrado.y : 0;
        abiertoAlto = Math.min(apilada ? r.height : vh * 0.9, vw * (apilada ? 0.465 : 0.44) * ALTO);
    }

    function suave(a, b, x) { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }
    function mezcla(a, b, t) { return a + (b - a) * t; }

    var meta = 0, p = 0, entrada = 0, raton = { x: 0, y: 0, mx: 0, my: 0 }, corriendo = false, antes = 0, visible = true;

    function avance() {
        var r = portada.getBoundingClientRect(), recorrido = r.height - fijo.clientHeight;
        return Math.min(1, Math.max(0, (fijo.getBoundingClientRect().top - r.top) / Math.max(1, recorrido)));
    }

    function dibujar() {
        var e = 1 - Math.pow(1 - entrada, 3);
        hojas.forEach(function (hoja, i) { var desde = 0.03 + i * 0.67 * DURA; hoja.doblar(suave(desde, desde + DURA, p)); });
        var centra = suave(0.02, 0.5, p), gira = 1 - suave(0.05, 0.72, p);
        libro.rotation.set((-0.24 + raton.y * 0.07) * gira - (1 - e) * 0.5, (0.24 + raton.x * 0.1) * gira, -0.1 * gira + (1 - e) * 0.25);
        // El centro de giro va del medio de la tapa al lomo
        var cxLibro = mezcla(0.5, 0, centra);
        var alto = mezcla(cerrado.alto, abiertoAlto, centra);
        var px = ALTO / alto, d = vh * px / (2 * tan);
        var c = Math.cos(libro.rotation.y) * Math.cos(libro.rotation.z), s = Math.sin(libro.rotation.z) * Math.cos(libro.rotation.x);
        libro.position.set(-cxLibro * c, -cxLibro * s + (1 - e) * 0.25, 0);
        camara.position.set(-cerrado.x * px * (1 - centra), mezcla(cerrado.y, abiertoY, centra) * px, d);
        // Al costado, el texto deja el lugar antes de que la tapa lo pise; en una columna se queda
        var ve = apilada ? 1 : 1 - suave(0.1, 0.26, p);
        texto.style.setProperty('--ve', ve.toFixed(3));
        texto.classList.toggle('im-ido', ve < 0.02);
        render.render(escena, camara);
    }

    function cuadro(ahora) {
        var dt = Math.min(0.05, (ahora - antes) / 1000 || 0.016), k = 1 - Math.pow(0.0009, dt);
        antes = ahora;
        meta = avance();
        p += (meta - p) * k;
        raton.x += (raton.mx - raton.x) * k * 0.6;
        raton.y += (raton.my - raton.y) * k * 0.6;
        entrada = Math.min(1, entrada + dt / 1.1);
        dibujar();
        var quieto = Math.abs(meta - p) < 0.0004 && Math.abs(raton.mx - raton.x) < 0.002 && Math.abs(raton.my - raton.y) < 0.002 && entrada === 1;
        if (quieto || !visible) { corriendo = false; return; }
        requestAnimationFrame(cuadro);
    }
    function despertar() {
        if (corriendo || !visible) return;
        corriendo = true;
        antes = performance.now();
        requestAnimationFrame(cuadro);
    }

    function empezar() {
        lienzo.addEventListener('webglcontextlost', function (e) { e.preventDefault(); portada.classList.remove('im-3d'); visible = false; });
        portada.classList.add('im-3d');
        medir();
        p = meta = avance();
        if (p > 0.02) entrada = 1;
        dibujar();
        new IntersectionObserver(function (x) { visible = x[0].isIntersecting; despertar(); }).observe(portada);
        window.addEventListener('scroll', despertar, { passive: true });
        window.addEventListener('resize', function () { medir(); despertar(); });
        if (window.matchMedia('(hover: hover)').matches) portada.addEventListener('pointermove', function (e) {
            raton.mx = e.clientX / vw * 2 - 1;
            raton.my = e.clientY / vh * 2 - 1;
            despertar();
        }, { passive: true });
    }
    function porCuadro(f) { return new Promise(function (sigue, falla) { requestAnimationFrame(function () { setTimeout(function () { try { sigue(f()); } catch (e) { falla(e); } }); }); }); }

    return pendientes.reduce(function (antes, paso) { return antes.then(function () { return porCuadro(paso); }); }, Promise.resolve())
        .then(function () { return render.compileAsync(escena, camara); })
        .then(function () { return porCuadro(empezar); });
};
