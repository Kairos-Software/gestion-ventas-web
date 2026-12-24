/* La mesa giratoria de la portada de Ronda (three.js, ver vendor/three-revista-*.min.js).
   Un plato de cerámica esmaltada con el nombre del negocio en el borde y los productos parados
   encima. El plato mide 1 de radio; `encuadre` dice en qué lugar de la pantalla tiene que quedar
   y la cámara se acomoda a eso, así nunca pisa los textos, que son HTML.
   `alto` va de 0 (sentado a la mesa) a 1 (mirándola desde arriba, los productos se acuestan).
   `material`: loza (del color que eligió el negocio), piedra, madera o metal. */
window.RondaEscena = function (fijo, puestos, texto, material) {
    'use strict';
    var T = window.THREE, DIST = 4.4, GRADO = Math.PI / 180, MESA = -0.05, BORDE = [0.735, 0.955];
    var n = puestos.length, lugares = Math.max(n, 3), anillo = n > 1 ? 0.45 : 0;

    var lienzo = document.createElement('canvas');
    lienzo.setAttribute('aria-hidden', 'true');
    // Sin placa de video la dibuja el procesador: alcanza para una escena quieta, no para una que se mueve
    var sonda = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true }), quieta = !sonda;
    if (sonda) { sonda = sonda.getExtension('WEBGL_lose_context'); if (sonda) sonda.loseContext(); }
    var render = new T.WebGLRenderer({ canvas: lienzo, antialias: true, alpha: true, powerPreference: 'high-performance' });
    render.toneMapping = T.NoToneMapping;                    // el plato tiene que ser del color del negocio
    render.outputColorSpace = T.SRGBColorSpace;
    render.shadowMap.enabled = true;
    render.shadowMap.type = 3;                               // VSM: sombras de borde suave
    var escena = new T.Scene(), camara = new T.PerspectiveCamera(20, 1, 0.5, 14), Punto = camara.position.constructor;
    var sol = new T.DirectionalLight(0xffffff, 2.1), ambiente = new T.AmbientLight(0xffffff, 1.45);
    sol.position.set(-2.1, 4.2, -1.5);
    sol.castShadow = true;
    sol.shadow.mapSize.set(1024, 1024);
    sol.shadow.radius = 7;
    sol.shadow.blurSamples = 14;
    sol.shadow.bias = -0.0006;
    var s = sol.shadow.camera;
    s.left = s.bottom = -1.5;
    s.right = s.top = 1.5;
    s.near = 2;
    s.far = 8;
    escena.add(sol, ambiente);

    var W = 1, H = 1, detalle = quieta ? 1 : Math.min(window.devicePixelRatio || 1, 1.75), cuadroA, cuadroB, inclina;

    function color(nombre) { return new T.Color(getComputedStyle(document.documentElement).getPropertyValue(nombre).trim()); }

    /* ── El plato: un perfil que da la vuelta, como en el torno ─────── */
    var PERFIL = [[0, 0], [0.3, 0], [0.55, 0.001], [0.625, 0.007], [0.67, 0.03], [0.705, 0.049], [0.76, 0.057], [0.88, 0.066], [0.965, 0.073], [0.99, 0.071], [1, 0.06], [0.988, 0.048], [0.94, 0.04], [0.74, 0.016], [0.63, -0.02], [0.61, MESA]];
    function tornear(puntos, pasos, lados) {
        var fino = [], i, j, k;
        for (i = 0; i < puntos.length - 1; i++) for (j = 0; j < pasos; j++) {      // curva suave que pasa por cada punto
            var p0 = puntos[Math.max(0, i - 1)], p1 = puntos[i], p2 = puntos[i + 1], p3 = puntos[Math.min(puntos.length - 1, i + 2)], t = j / pasos;
            fino.push([0, 1].map(function (c) { return 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t * t * t); }));
        }
        fino.push(puntos[puntos.length - 1]);
        var pos = [], nor = [], vuelta = [], ind = [], filas = fino.length;
        fino.forEach(function (p, f) {
            var a = fino[Math.max(0, f - 1)], b = fino[Math.min(filas - 1, f + 1)], dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1;
            for (k = 0; k <= lados; k++) {
                var g = k / lados * Math.PI * 2, sg = Math.sin(g), cg = Math.cos(g);
                pos.push(p[0] * sg, p[1], p[0] * cg);
                nor.push(-dy / l * sg, dr / l, -dy / l * cg);
                vuelta.push(k / lados);
            }
        });
        for (i = 0; i < filas - 1; i++) for (k = 0; k < lados; k++) { var q = i * (lados + 1) + k, r = q + lados + 1; ind.push(q, r, r + 1, q, r + 1, q + 1); }
        var geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3));
        geo.setAttribute('normal', new T.BufferAttribute(new Float32Array(nor), 3));
        geo.setAttribute('vuelta', new T.BufferAttribute(new Float32Array(vuelta), 1));
        geo.setIndex(ind);
        return geo;
    }

    /* Lo escrito en el borde: una tira que se repite las veces que entra en la vuelta, con el texto centrado adelante */
    var letras = { value: null }, veces = { value: 1 }, tinta = { value: new T.Color() }, cuarto = { value: new T.Color() };
    function escribir() {
        var largo = Math.PI * 2 * 0.84, ancho = BORDE[1] - BORDE[0], cuerpo = 0.112, px = 900, c = document.createElement('canvas'), x = c.getContext('2d');
        var letra = function (k) { return '500 ' + k + 'px Unbounded, system-ui, sans-serif'; };
        x.font = letra(100);
        var mide = x.measureText(texto).width / 100 + 1.3;                          // en cuerpos, con la separación
        if (mide * cuerpo > largo) cuerpo = largo / mide;
        veces.value = Math.max(1, Math.floor(largo / (mide * cuerpo) + 0.15));
        var tramo = largo / veces.value;
        px = Math.min(px, render.capabilities.maxTextureSize / tramo, 8192 / tramo);
        c.width = Math.round(tramo * px);
        c.height = Math.round(ancho * px);
        x.font = letra(cuerpo * px);
        x.textAlign = 'center';
        x.textBaseline = 'alphabetic';
        x.fillText(texto, c.width / 2, c.height / 2 + cuerpo * px * 0.36);
        x.beginPath();
        x.arc(0, c.height / 2, cuerpo * px * 0.1, 0, 7);
        x.arc(c.width, c.height / 2, cuerpo * px * 0.1, 0, 7);
        x.fill();
        if (letras.value) letras.value.dispose();
        letras.value = new T.CanvasTexture(c);
        letras.value.wrapS = T.RepeatWrapping;
        letras.value.anisotropy = Math.min(8, render.capabilities.getMaxAnisotropy());
    }

    var loza = new T.MeshLambertMaterial({ dithering: true });
    loza.onBeforeCompile = function (m) {
        m.uniforms.letras = letras;
        m.uniforms.veces = veces;
        m.uniforms.tinta = tinta;
        m.uniforms.cuarto = cuarto;
        m.uniforms.pasta = { value: Math.max(0, ['loza', 'piedra', 'madera', 'metal'].indexOf(material)) };
        m.vertexShader = 'attribute float vuelta; varying float vVuelta; varying vec3 vLugar;\n' + m.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vVuelta = vuelta; vLugar = position;');
        m.fragmentShader = 'uniform sampler2D letras; uniform float veces; uniform vec3 tinta; uniform vec3 cuarto; uniform int pasta; varying float vVuelta; varying vec3 vLugar;\n' +
            'float azar(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n' +
            'float ruido(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(azar(i), azar(i + vec2(1., 0.)), f.x), mix(azar(i + vec2(0., 1.)), azar(i + 1.), f.x), f.y); }\n' +
            // De qué está hecho: cuánto aclara u oscurece el color en cada punto
            'float veta(vec3 p, float r, float g){ float c = 1.;\n' +
            ' if (pasta == 1) { float n = ruido(p.xz * 46.); c = .93 + .1 * ruido(p.xz * 9.) - .5 * smoothstep(.8, .95, n) * step(.45, azar(floor(p.xz * 46.))); }\n' +
            ' else if (pasta == 2) { float a = length((p.xz + vec2(.5, 2.3)) * vec2(1., .42)) * 26. + ruido(p.xz * vec2(3., 1.4)) * 2.6; c = .84 + .2 * smoothstep(0., .8, abs(fract(a) - .5) * 2.) + .05 * ruido(vec2(p.x * 160., p.z * 7.)); }\n' +
            ' else if (pasta == 3) { c = .9 + .12 * ruido(vec2(r * 320., g * 5.)) + .12 * pow(abs(cos(g * 6.2832 + .7)), 5.); }\n' +
            ' return c; }\n' +
            'float panel(vec2 p, vec2 c, vec2 h, float b){ vec2 d = abs(p - c) - h; return (1. - smoothstep(-b, b, d.x)) * (1. - smoothstep(-b, b, d.y)); }\n' +
            // Lo que refleja el esmalte: el cuarto, del color de la mesa, y una ventana de dos hojas (una al fondo y otra en el techo)
            'vec3 reflejo(vec3 d){ vec3 c = cuarto * mix(.5, 1.25, smoothstep(-.1, .9, d.y)); float l = 0.;\n' +
            ' if (d.z < -.05) { vec2 p = d.xy / -d.z; l += panel(p, vec2(-.175, .5), vec2(.05, .2), .02) + panel(p, vec2(-.06, .5), vec2(.05, .2), .02); }\n' +
            ' if (d.y > .3) { vec2 p = d.xz / d.y; l += .9 * (panel(p, vec2(-.085, -.07), vec2(.026, .05), .012) + panel(p, vec2(-.025, -.07), vec2(.026, .05), .012)); }\n' +
            ' return c + vec3(1., .985, .96) * l * 2.4; }\n' +
            m.fragmentShader
                .replace('#include <color_fragment>', '#include <color_fragment>\n float r = length(vLugar.xz); float arriba = step(.02, vLugar.y); diffuseColor.rgb *= veta(vLugar, r, vVuelta);\n' +
                    ' float escrito = texture2D(letras, vec2(vVuelta * veces + .5, (' + BORDE[1] + ' - r) / ' + (BORDE[1] - BORDE[0]).toFixed(3) + ')).a * step(' + BORDE[0] + ', r) * step(r, ' + BORDE[1] + ');\n' +
                    ' float fw = fwidth(r); float hilo = 1. - smoothstep(.0028, .0028 + fw * 1.2, abs(r - .975));\n' +
                    ' diffuseColor.rgb = mix(diffuseColor.rgb, tinta, max(escrito, hilo) * arriba);\n' +
                    ' diffuseColor.rgb *= 1. - .16 * (1. - smoothstep(0., .06, abs(r - .645))) * step(vLugar.y, .04);')
                .replace('#include <opaque_fragment>', ' vec3 mira = normalize(vViewPosition), nn = normalize(normal);\n' +
                    ' float f = .035 + .965 * pow(1. - clamp(dot(nn, mira), 0., 1.), 5.);\n' +
                    ' vec3 dd = inverseTransformDirection(reflect(-mira, nn), viewMatrix);\n' +
                    // La piedra y la madera casi no reflejan; el metal, el doble que la loza
                    ' float brillo = pasta == 1 ? .12 : pasta == 2 ? .3 : pasta == 3 ? 2.4 : 1.;\n' +
                    ' outgoingLight = mix(outgoingLight, reflejo(dd), clamp(f * brillo, 0., .55));\n#include <opaque_fragment>');
    };
    var plato = new T.Mesh(tornear(PERFIL, 6, 168), loza);
    plato.castShadow = plato.receiveShadow = true;
    escena.add(plato);

    /* La mesa no se dibuja: es el color de la página. Solo recibe la sombra. */
    var piso = new T.Mesh(new T.PlaneGeometry(9, 9), new T.ShadowMaterial({ opacity: 0.34 }));
    piso.rotation.x = -Math.PI / 2;
    piso.position.y = MESA;
    piso.receiveShadow = true;
    escena.add(piso);

    function mancha(fuerza, medio) {
        var c = document.createElement('canvas'), x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
        c.width = c.height = 128;
        g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, 'rgba(0,0,0,' + fuerza + ')');
        g.addColorStop(medio, 'rgba(0,0,0,' + fuerza * 0.62 + ')');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g;
        x.fillRect(0, 0, 128, 128);
        return new T.CanvasTexture(c);
    }
    var bajo = new T.Mesh(new T.PlaneGeometry(2.5, 2.5), new T.MeshLambertMaterial({ map: mancha(0.75, 0.62), transparent: true, depthWrite: false }));
    bajo.rotation.x = -Math.PI / 2;
    bajo.position.set(0.06, MESA + 0.001, 0.05);
    bajo.renderOrder = -1;
    escena.add(bajo);

    /* ── Los productos ──────────────────────────────────────────────── */
    function redondear(img) {       // foto con fondo propio: una lámina de esquinas redondas
        var k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas'), x = c.getContext('2d');
        var a = c.width = Math.round(img.naturalWidth * k), b = c.height = Math.round(img.naturalHeight * k);
        x.beginPath();
        x.roundRect(1, 1, a - 2, b - 2, Math.min(a, b) * 0.07);
        x.clip();
        x.drawImage(img, 0, 0, a, b);
        return { lienzo: c, m: { izq: 0, der: a, sup: 0, inf: b } };
    }
    var contacto = mancha(0.8, 0.5);
    var piezas = puestos.map(function (puesto) {
        var corte = window.recortarProducto(puesto.foto) || redondear(puesto.foto), m = corte.m, L = corte.lienzo, w = m.der - m.izq, h = m.inf - m.sup;
        var u = Math.min(0.8 / w, 0.74 / h);                                        // del tamaño más grande que entra
        var tex = new T.CanvasTexture(L);
        tex.colorSpace = T.SRGBColorSpace;
        tex.anisotropy = Math.min(8, render.capabilities.getMaxAnisotropy());
        render.initTexture(tex);
        var dx = (L.width / 2 - (m.izq + m.der) / 2) * u, dy = (m.inf - L.height / 2) * u, geo = new T.PlaneGeometry(L.width * u, L.height * u);
        function lamina(mat) { var x = new T.Mesh(geo, mat); x.position.set(dx, dy, 0); return x; }
        var grupo = new T.Group(), eje = new T.Group();       // el grupo va sobre el plato; el eje se acuesta al mirar desde arriba
        var cara = lamina(new T.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.72, color: 0x5a5a5a, transparent: true, depthWrite: false }));
        cara.renderOrder = 4;
        eje.add(cara);
        [0, 0.05, 0.1].forEach(function (z) {                 // siluetas que solo dan sombra: así tiene cuerpo
            var x = lamina(new T.MeshLambertMaterial({ map: tex, alphaTest: 0.5, colorWrite: false, depthWrite: false }));
            x.position.z = z;
            x.castShadow = true;
            eje.add(x);
        });
        // El esmalte lo refleja apenas, y solo cerca del apoyo
        var espejo = lamina(new T.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.8, color: 0, transparent: true, depthWrite: false, depthTest: false, opacity: 0.3 }));
        espejo.scale.y = -1;
        espejo.position.y = -dy;
        espejo.renderOrder = 2;
        espejo.material.onBeforeCompile = function (s) {
            s.vertexShader = 'varying float vCae; varying vec3 vMundo;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCae = position.y + ' + dy.toFixed(4) + '; vMundo = (modelMatrix * vec4(position, 1.)).xyz;');
            // Solo se ve en el hondo del plato: se calcula en qué punto de la loza rebota la mirada
            s.fragmentShader = 'varying float vCae; varying vec3 vMundo;\n' + s.fragmentShader.replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\n vec3 toca = cameraPosition + (vMundo - cameraPosition) * cameraPosition.y / (cameraPosition.y - vMundo.y);\n diffuseColor.a *= (1. - smoothstep(0., .2, vCae)) * (1. - smoothstep(.54, .62, length(toca.xz)));');
        };
        espejo.material.customProgramCacheKey = function () { return 'espejo' + dy.toFixed(4); };
        var apoyo = new T.Mesh(new T.PlaneGeometry(w * u * 1.12, Math.min(0.2, w * u * 0.42)), new T.MeshLambertMaterial({ map: contacto, transparent: true, depthWrite: false }));
        apoyo.rotation.x = -Math.PI / 2;
        apoyo.position.y = 0.003;
        apoyo.renderOrder = 3;
        grupo.add(eje, espejo, apoyo);
        escena.add(grupo);
        return { grupo: grupo, eje: eje, cara: cara, espejo: espejo, apoyo: apoyo, ancho: w * u, alto: h * u };
    });
    var altoMax = piezas.reduce(function (a, p) { return Math.max(a, p.alto); }, 0.4);

    function pintar() {
        loza.color.copy(color('--fuente'));
        tinta.value.copy(color('--escrito'));
        cuarto.value.copy(color('--fondo'));
    }

    /* ── La cámara ──────────────────────────────────────────────────── */
    // zona: el lugar libre entre los textos, en píxeles de `fijo`
    function encuadrar(zona) {
        W = fijo.clientWidth;
        H = fijo.clientHeight;
        render.setPixelRatio(detalle);
        render.setSize(W, H, false);
        camara.aspect = W / H;
        var tope = Math.min(W * 0.46, zona.w * 0.47);                              // el plato entra entero, con aire a los lados
        function medidas(e) {       // cuánto ocupa hacia arriba y hacia abajo del centro, con el plato de radio 1
            var sn = Math.sin(e), cs = Math.cos(e);
            function en(y, z) { return (y * cs - z * sn) * DIST / (DIST - z * cs - y * sn); }
            return { sube: Math.max(en(altoMax, anillo), en(altoMax * 0.54, -anillo), en(0.07, -1)), baja: 0.04 - en(0, 1) };
        }
        // Si manda el ancho (un teléfono o una tablet parados), se mira desde más arriba para llenar el alto
        var e = 15 * GRADO, m = medidas(e);
        while (e < 46 * GRADO && (m.sube + m.baja) * tope < zona.h) m = medidas(e += GRADO);
        var R = Math.min(zona.h / (m.sube + m.baja), tope), sobra = zona.h - (m.sube + m.baja) * R;
        inclina = e;
        cuadroA = { R: R, x: zona.x + zona.w / 2, y: zona.y + zona.h - m.baja * R - sobra * 0.45 };
        var libre = H - parseFloat(getComputedStyle(fijo).paddingBottom);          // abajo va la bandeja
        cuadroB = { R: Math.min(W * 0.46, libre * 0.46), x: W / 2, y: libre / 2 };
    }
    function mezcla(a, b, t) { return a + (b - a) * t; }
    function suave(a, b, x) { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); }
    function ubicar(alto, lado) {
        var t = suave(0, 1, alto), e = mezcla(inclina, 84 * GRADO, t), az = lado * 0.05 * (1 - t), R = mezcla(cuadroA.R, cuadroB.R, t);
        camara.fov = 2 * Math.atan(H / (2 * R * DIST)) / GRADO;
        camara.position.set(Math.sin(az) * Math.cos(e) * DIST, Math.sin(e) * DIST, Math.cos(az) * Math.cos(e) * DIST);
        camara.lookAt(0, 0, 0);
        camara.setViewOffset(W, H, W / 2 - mezcla(cuadroA.x, cuadroB.x, t), H / 2 - mezcla(cuadroA.y, cuadroB.y, t), W, H);
        camara.updateMatrixWorld();
        return { t: t, e: e };
    }

    /* ── Dibujo ─────────────────────────────────────────────────────── */
    // giro: qué producto está adelante (1.5 = entre el segundo y el tercero); alba de 0 a 1 (la entrada); lado de -1 a 1 (el puntero)
    function dibujar(giro, alto, alba, lado) {
        var v = ubicar(alto, lado), t = v.t, paso = Math.PI * 2 / lugares;
        plato.rotation.y = -giro * paso;
        piezas.forEach(function (p, i) {
            var g = n > 1 ? (i - giro) * paso : 0, cerca = Math.max(0, Math.cos(g)), entra = n > 1 ? suave(0.18 + i * 0.09, 0.52 + i * 0.09, alba) : suave(0.2, 0.8, alba);
            var talla = mezcla(mezcla(0.54, 1, cerca * cerca * cerca), n > 1 ? Math.min(0.66, 0.32 / Math.max(p.ancho, p.alto)) : 1, t) * mezcla(0.86, 1, entra);
            var lejos = n > 1 ? mezcla(anillo, 0.48, t) : 0;              // desde arriba se abren, para dejar libre el centro
            p.grupo.position.set(Math.sin(g) * lejos, (1 - entra) * 0.3, Math.cos(g) * lejos);
            p.grupo.scale.setScalar(talla);
            p.eje.rotation.x = -v.e * t;
            p.eje.position.set(0, t * 0.05, t * p.alto / 2);              // acostado, queda centrado en su lugar
            p.cara.material.opacity = entra;
            p.espejo.material.opacity = 0.3 * entra * (1 - suave(0, 0.35, t));
            p.apoyo.material.opacity = entra * (1 - suave(0.1, 0.6, t));
            p.espejo.visible = p.espejo.material.opacity > 0.01;
        });
        render.render(escena, camara);
    }
    // Dónde quedó cada producto en la pantalla, para poner su enlace encima
    var punto = new Punto();
    function lugar(i) {
        var p = piezas[i], cara = p.cara;
        function px(x, y) { punto.set(x, y, 0).applyMatrix4(p.eje.matrixWorld).project(camara); return [(punto.x + 1) / 2 * W, (1 - punto.y) / 2 * H]; }
        cara.updateWorldMatrix(true, false);
        var a = px(-p.ancho / 2, p.alto), b = px(p.ancho / 2, 0);
        return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]), frente: p.grupo.position.z };
    }

    pintar();
    escribir();
    return {
        lienzo: lienzo,
        quieta: quieta,
        // Cuánto tarda en serio un cuadro: leer un punto obliga a terminar de dibujarlo
        esperar: function () { var t = performance.now(), gl = render.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return performance.now() - t; },
        encuadrar: encuadrar,
        dibujar: dibujar,
        lugar: lugar,
        pintar: pintar,
        lugares: lugares,
        radio: function () { return cuadroA.R; },
        radioArriba: function () { return cuadroB.R; },
        aliviar: function () { if (detalle <= 1) return false; detalle = Math.max(1, detalle * 0.7); render.setPixelRatio(detalle); render.setSize(W, H, false); return true; },
        soltar: function () { render.dispose(); lienzo.remove(); },
    };
};
