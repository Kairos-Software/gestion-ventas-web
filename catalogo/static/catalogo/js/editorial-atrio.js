/* El recorrido en 3D de la portada de Atrio (three.js, ver vendor/three-revista-*.min.js).
   El lugar de cada cosa lo pone el CSS: acá se miden la foto, el pie y el piso de
   cada espacio y se construye el muro alrededor, así el texto (que es HTML) queda
   siempre calzado sobre el muro. La cámara solo se corre de costado.
   La luz: un sol con sombra real y, horneado en cada vértice, el rebote de los
   muros de color (por eso un muro blanco toma el color del que tiene al lado). */
window.AtrioEscena = function (fijo, espacios) {
    'use strict';
    var T = window.THREE;
    var ALTO = 4, CAMPO = 34, GRADO = Math.PI / 180, DIST = ALTO / 2 / Math.tan(CAMPO / 2 * GRADO);
    var HONDO_TABIQUE = 1.25, GROSOR = 0.16, PIE_ATRAS = 0.18, PIE_FRENTE = 1, PRODUCTO_Z = 0.58, HONDO_VANO = 0.5;
    var CIELO, SOL, CELDA = 0.2, RAYOS = 72;

    function factor(z) { return DIST / (DIST - z); }         // cuánto más rápido (y grande) se ve lo que está delante del muro
    function lineal(nombre) {
        var c = new T.Color(getComputedStyle(document.documentElement).getPropertyValue(nombre).trim());
        return [c.r, c.g, c.b];
    }
    function claridad(c) { return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }

    var lienzo = document.createElement('canvas');
    lienzo.setAttribute('aria-hidden', 'true');
    var render = new T.WebGLRenderer({ canvas: lienzo, antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
    render.toneMapping = T.NoToneMapping;                    // los muros tienen que ser exactamente del color del negocio
    render.outputColorSpace = T.SRGBColorSpace;
    render.shadowMap.enabled = true;
    render.shadowMap.type = T.PCFSoftShadowMap;
    var escena = new T.Scene(), camara = new T.PerspectiveCamera(CAMPO, 1, 0.1, 40);
    var sol = new T.DirectionalLight(0xffffff, 1);
    sol.castShadow = true;
    sol.shadow.camera.near = 0.5;
    sol.shadow.camera.far = 26;
    sol.shadow.bias = -0.0004;
    sol.shadow.normalBias = 0.012;
    escena.add(sol, sol.target);

    var W, H, U, ancho, paso, ojo, cajas, mallas, horno, detalle = Math.min(window.devicePixelRatio || 1, 1.75);

    /* ── Los materiales ─────────────────────────────────────────────── */
    function revoque(color) {
        var m = new T.MeshLambertMaterial({ color: new T.Color(color[0], color[1], color[2]), dithering: true });
        m.onBeforeCompile = function (s) {
            s.vertexShader = 'attribute vec3 luz; varying vec3 vLuz; varying vec3 vLugar;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vLuz = luz; vLugar = position;');
            s.fragmentShader = 'varying vec3 vLuz; varying vec3 vLugar;\n' +
                'float azar(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}\n' +
                'float ruido(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(azar(i),azar(i+vec3(1,0,0)),f.x),mix(azar(i+vec3(0,1,0)),azar(i+vec3(1,1,0)),f.x),f.y),mix(mix(azar(i+vec3(0,0,1)),azar(i+vec3(1,0,1)),f.x),mix(azar(i+vec3(0,1,1)),azar(i+vec3(1,1,1)),f.x),f.y),f.z);}\n' +
                s.fragmentShader
                    .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= 1. + (ruido(vLugar * vec3(2.2, 3.1, 2.2)) - .5) * .05 + (ruido(vLugar * 38.) - .5) * .028;')
                    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse += vLuz * diffuseColor.rgb;');
        };
        return m;
    }

    /* ── Las cajas: muros, tabiques, pies y piso ────────────────────── */
    // Caras: eje de la normal, sentido, y los otros dos ejes.
    var CARAS = { 'z+': [2, 1, 0, 1], 'x+': [0, 1, 2, 1], 'x-': [0, -1, 2, 1], 'y+': [1, 1, 0, 2], 'y-': [1, -1, 0, 2] };
    function caja(tramo, a, b, color, caras, celda) {
        if (b[0] - a[0] < 0.002 || b[1] - a[1] < 0.002) return;
        cajas.push({ tramo: tramo, a: a, b: b, c: color });
        var pos = [], nor = [], ind = [];
        (caras || ['z+', 'x+', 'x-', 'y+', 'y-']).forEach(function (cual) {
            var f = CARAS[cual], eje = f[0], s = f[1], u = f[2], v = f[3], base = pos.length / 3, d = celda || CELDA;
            var nu = Math.max(1, Math.min(90, Math.ceil((b[u] - a[u]) / d))), nv = Math.max(1, Math.min(60, Math.ceil((b[v] - a[v]) / d)));
            var derecho = (eje === 1 ? -1 : eje === 0 ? -1 : 1) * s > 0;
            for (var j = 0; j <= nv; j++) for (var i = 0; i <= nu; i++) {
                var p = [0, 0, 0], n = [0, 0, 0];
                p[eje] = s > 0 ? b[eje] : a[eje];
                p[u] = a[u] + (b[u] - a[u]) * i / nu;
                p[v] = a[v] + (b[v] - a[v]) * j / nv;
                n[eje] = s;
                pos.push(p[0], p[1], p[2]);
                nor.push(n[0], n[1], n[2]);
            }
            for (j = 0; j < nv; j++) for (i = 0; i < nu; i++) {
                var k = base + j * (nu + 1) + i, l = k + nu + 1;
                if (derecho) ind.push(k, k + 1, l + 1, k, l + 1, l); else ind.push(k, l + 1, k + 1, k, l, l + 1);
            }
        });
        var g = new T.BufferGeometry(), luz = new Float32Array(pos.length).fill(CIELO);
        g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3));
        g.setAttribute('normal', new T.BufferAttribute(new Float32Array(nor), 3));
        g.setAttribute('luz', new T.BufferAttribute(luz, 3));
        g.setIndex(ind);
        var m = new T.Mesh(g, revoque(color));
        m.castShadow = m.receiveShadow = true;
        escena.add(m);
        mallas.push(m);
        horno.piezas.push({ tramo: tramo, pos: pos, nor: nor, suma: new Float32Array(pos.length), atributo: g.attributes.luz });
    }

    /* ── El rebote de la luz ────────────────────────────────────────── */
    var choque = { t: 0, caja: null, eje: 0, s: 1 };
    function trazar(lista, ox, oy, oz, dx, dy, dz, cualquiera) {
        var cerca = 1e9, golpe = null, eje = 0, s = 1, ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
        for (var i = 0; i < lista.length; i++) {
            var c = lista[i], a = c.a, b = c.b;
            var x1 = (a[0] - ox) * ix, x2 = (b[0] - ox) * ix, y1 = (a[1] - oy) * iy, y2 = (b[1] - oy) * iy, z1 = (a[2] - oz) * iz, z2 = (b[2] - oz) * iz;
            var ex = ix < 0 ? x2 : x1, sx = ix < 0 ? x1 : x2, ey = iy < 0 ? y2 : y1, sy = iy < 0 ? y1 : y2, ez = iz < 0 ? z2 : z1, sz = iz < 0 ? z1 : z2;
            var entra = ex > ey ? (ex > ez ? ex : ez) : (ey > ez ? ey : ez), sale = sx < sy ? (sx < sz ? sx : sz) : (sy < sz ? sy : sz);
            if (entra > sale || entra < 1e-4 || entra >= cerca) continue;
            if (cualquiera) return true;
            cerca = entra;
            golpe = c;
            eje = entra === ex ? 0 : entra === ey ? 1 : 2;
            s = (eje === 0 ? dx : eje === 1 ? dy : dz) < 0 ? 1 : -1;
        }
        if (cualquiera) return false;
        choque.t = cerca;
        choque.caja = golpe;
        choque.eje = eje;
        choque.s = s;
        return golpe !== null;
    }
    function hacia(az, el) { return [Math.sin(az * GRADO) * Math.cos(el * GRADO), Math.sin(el * GRADO), Math.cos(az * GRADO) * Math.cos(el * GRADO)]; }
    // Un rayo más por vértice, siempre los mismos para todos: la imagen se va asentando sin ruido.
    function pasada() {
        var k = ++horno.hechos, fi = 2 * Math.PI * ((k * 0.6180339887) % 1), v = 0, f = 0.5;
        for (var n = k; n; n >>= 1, f /= 2) if (n & 1) v += f;
        var r = Math.sqrt(v), lx = r * Math.cos(fi) + 1e-5, ly = r * Math.sin(fi) + 1e-5, lz = Math.sqrt(1 - v) + 1e-5;
        var rayo = hacia(-36, 44), pega = SOL / rayo[2];
        horno.piezas.forEach(function (p) {
            var lista = horno.vecinas[p.tramo], pos = p.pos, nor = p.nor, suma = p.suma, salida = p.atributo.array;
            for (var i = 0; i < pos.length; i += 3) {
                var nx = nor[i], ny = nor[i + 1], nz = nor[i + 2], dx, dy, dz;
                if (nz) { dx = lx; dy = ly; dz = lz * nz; } else if (nx) { dx = lz * nx; dy = ly; dz = lx; } else { dx = lx; dy = lz * ny; dz = ly; }
                var ox = pos[i] + nx * 0.004 + dx * 0.004, oy = pos[i + 1] + ny * 0.004 + dy * 0.004, oz = pos[i + 2] + nz * 0.004 + dz * 0.004, R, G, B;
                if (trazar(lista, ox, oy, oz, dx, dy, dz, false)) {
                    var c = choque.caja.c, cae = choque.s * rayo[choque.eje], luz = CIELO * 0.8, t = choque.t - 0.004, e = choque.eje, s = choque.s * 0.004;
                    if (cae > 0 && !trazar(lista, ox + dx * t + (e === 0 ? s : 0), oy + dy * t + (e === 1 ? s : 0), oz + dz * t + (e === 2 ? s : 0), rayo[0], rayo[1], rayo[2], true)) luz += cae * pega;
                    R = c[0] * luz * 1.02;
                    G = c[1] * luz * 0.99;
                    B = c[2] * luz * 0.94;
                } else {
                    var cielo = CIELO * (dy > 0 ? 1 + dy * 0.25 : 1 + dy * 0.4);
                    R = cielo * 0.96;
                    G = cielo;
                    B = cielo * 1.07;
                }
                salida[i] = (suma[i] += R) / k;
                salida[i + 1] = (suma[i + 1] += G) / k;
                salida[i + 2] = (suma[i + 2] += B) / k;
            }
            p.atributo.needsUpdate = true;
        });
    }
    function hornear(ms) {
        if (!horno || horno.hechos >= RAYOS) return false;
        var fin = performance.now() + ms;
        do pasada(); while (horno.hechos < RAYOS && performance.now() < fin);
        return true;
    }

    /* ── Las fotos ──────────────────────────────────────────────────────
       Con fondo blanco se recorta (vaciando desde los bordes, así lo blanco del
       propio producto no se pierde) y se para sobre un pie. Con fondo propio,
       es lo que se ve por un vano del muro. */
    function recortar(img) {
        var escala = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
        var a = Math.round(img.naturalWidth * escala), b = Math.round(img.naturalHeight * escala);
        var c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }), total = a * b, i, j, k;
        c.width = a;
        c.height = b;
        x.drawImage(img, 0, 0, a, b);
        var foto = x.getImageData(0, 0, a, b), p = foto.data, m = { izq: a, der: 0, sup: b, inf: 0 };
        function abarcar(k) { var i = k % a, j = (k - i) / a; m.izq = Math.min(m.izq, i); m.der = Math.max(m.der, i + 1); m.sup = Math.min(m.sup, j); m.inf = Math.max(m.inf, j + 1); }
        function lista() { return m.der - m.izq < 4 || m.inf - m.sup < 4 ? null : { lienzo: c, m: m }; }
        function esquinas(f) { return f(0) + f(a - 1) + f(total - a) + f(total - 1); }

        // Un PNG sin fondo ya viene recortado
        if (esquinas(function (k) { return p[k * 4 + 3] < 16; }) >= 3) {
            for (k = 0; k < total; k++) if (p[k * 4 + 3] > 40) abarcar(k);
            return lista();
        }
        x.globalCompositeOperation = 'destination-over';
        x.fillStyle = '#fff';
        x.fillRect(0, 0, a, b);
        foto = x.getImageData(0, 0, a, b);
        p = foto.data;

        var fuera = new Uint8Array(total), tono = new Uint8Array(total), tinte = new Uint8Array(total), pila = [], borde = 0, claros = 0;
        for (k = 0; k < total; k++) { i = k * 4; tono[k] = Math.min(p[i], p[i + 1], p[i + 2]); tinte[k] = Math.max(p[i], p[i + 1], p[i + 2]) - tono[k]; }
        function claro(k) { return tono[k] > 226 && tinte[k] < 16; }
        for (i = 0; i < a; i++) { borde += 2; claros += claro(i) + claro(total - 1 - i); }
        for (j = 0; j < b; j++) { borde += 2; claros += claro(j * a) + claro(j * a + a - 1); }
        if (esquinas(claro) < 3 || claros / borde < 0.35) return null;

        // El fondo se oscurece de a poco. Un cambio brusco es el borde de algo blanco (una etiqueta, una caja): ahí se frena.
        // Pasos: 1, el blanco franco; 2, lo que se oscurece a partir de ahí; 3, lo que sigue después de una sombra.
        var LEJOS = [4, -4, 4 * a, -4 * a];
        function probar(k, paso) {
            if (fuera[k] || !claro(k) || (paso === 1 && tono[k] < 246)) return;
            if (paso === 3 || tono[k] < 246) for (var h = 0; h < 4; h++) {
                var n = k + LEJOS[h], salto = fuera[n] ? tono[n] - tono[k] : 0;      // fuera de la foto, fuera[n] no existe
                if (salto > 10 || (paso === 3 && salto < -50)) return;
            }
            fuera[k] = 1;
            pila.push(k);
        }
        function extender(paso) {
            while (pila.length) {
                var k = pila.pop(), i = k % a;
                if (i) probar(k - 1, paso);
                if (i < a - 1) probar(k + 1, paso);
                if (k >= a) probar(k - a, paso);
                if (k < total - a) probar(k + a, paso);
            }
        }
        for (var paso = 1; paso < 3; paso++) {
            for (k = 0; k < total; k++) if (fuera[k]) pila.push(k);
            for (i = 0; i < a; i++) { probar(i, paso); probar(total - 1 - i, paso); }
            for (j = 0; j < b; j++) { probar(j * a, paso); probar(j * a + a - 1, paso); }
            extender(paso);
        }

        // La sombra que trae la foto en el apoyo: se sigue mientras oscurece de a poco.
        // Solo en la parte de abajo y con fondo debajo: si no, un borde que se aclara de a poco es el propio producto.
        var ronda = [], sombra = [], hasta = Math.round(Math.max(a, b) * 0.1), sup = b, inf = 0;
        for (k = 0; k < total; k++) if (!fuera[k]) { j = Math.floor(k / a); sup = Math.min(sup, j); inf = Math.max(inf, j); }
        var suelo = Math.round(inf - (inf - sup) * 0.2) * a;
        function brillo(k) { return tinte[k] > 22 ? -99 : p[k * 4 + 1]; }
        for (k = suelo; k < total; k++) if (fuera[k]) ronda.push(k);
        for (var vuelta = 0; vuelta < hasta && ronda.length; vuelta++) {
            var sigue = [];
            for (var w = 0; w < ronda.length; w++) {
                k = ronda[w];
                i = k % a;
                var aca = brillo(k), al = [i ? k - 1 : -1, i < a - 1 ? k + 1 : -1, k >= a ? k - a : -1, k < total - a ? k + a : -1];
                for (var h = 0; h < 4; h++) if (al[h] >= suelo && !fuera[al[h]] && (al[h] + a >= total || fuera[al[h] + a])) { var alla = brillo(al[h]); if (alla > 95 && Math.abs(alla - aca) < 9) { fuera[al[h]] = 1; sigue.push(al[h]); sombra.push(al[h]); } }
            }
            ronda = sigue;
        }
        pila = sombra;      // del otro lado de la sombra puede seguir el fondo: entre las patas de una mesa
        extender(3);

        // El canto: dos píxeles que se van haciendo transparentes
        var canto = new Uint8Array(total);
        for (var q = 1; q < 3; q++) for (k = 0; k < total; k++) {
            if (fuera[k] || canto[k]) continue;
            i = k % a;
            if ([i ? k - 1 : -1, i < a - 1 ? k + 1 : -1, k - a, k + a].some(function (n) { return q === 1 ? fuera[n] : canto[n] === 1; })) canto[k] = q;
        }
        for (k = 0; k < total; k++) {
            if (!fuera[k]) { abarcar(k); if (!canto[k]) continue; }
            var o = k * 4, alfa = Math.min(1, (255 - tono[k]) / 255 * (canto[k] ? 1.5 : 1));
            for (q = 0; q < 3; q++) p[o + q] = alfa ? Math.max(0, Math.min(255, (p[o + q] - 255 * (1 - alfa)) / alfa)) : 0;
            p[o + 3] = Math.round(alfa * 255);
        }
        x.putImageData(foto, 0, 0);
        return lista();
    }
    function textura(origen) {
        var t = new T.CanvasTexture(origen);
        t.colorSpace = T.SRGBColorSpace;
        t.anisotropy = Math.min(8, render.capabilities.getMaxAnisotropy());
        return t;
    }
    function lienzoDe(img) {      // una foto muy grande se achica antes de subirla a la placa
        var k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k);
        c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        return c;
    }
    var apoyo;
    function sombraApoyo() {
        if (apoyo) return apoyo;
        var c = document.createElement('canvas'), x = c.getContext('2d');
        c.width = c.height = 128;
        var g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, 'rgba(0,0,0,.62)');
        g.addColorStop(0.55, 'rgba(0,0,0,.34)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g;
        x.fillRect(0, 0, 128, 128);
        return (apoyo = new T.CanvasTexture(c));
    }
    function agregar(m) { escena.add(m); mallas.push(m); return m; }

    /* ── Construcción ───────────────────────────────────────────────── */
    function local(el, base) {       // rectángulo del elemento dentro de su espacio, sin importar dónde está la cámara
        var r = el.getBoundingClientRect();
        return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
    }
    function construir(pasoPx) {
        (mallas || []).forEach(function (m) { escena.remove(m); m.geometry.dispose(); m.material.dispose(); });
        cajas = [];
        mallas = [];
        W = fijo.clientWidth;
        H = fijo.clientHeight;
        U = H / ALTO;
        ancho = W / U;
        paso = pasoPx / U;
        horno = { piezas: [], vecinas: [], hechos: 0 };
        var color = { muro: lineal('--muro'), cal: lineal('--cal'), nicho: lineal('--nicho'), acento: lineal('--acento') };
        // Cuánto oscurece la sombra lo dice --muro-sombra, calculado para que el texto se lea también ahí
        var queda = claridad(color.muro) > 0.004 ? Math.max(0.38, Math.min(0.85, claridad(lineal('--muro-sombra')) / claridad(color.muro))) : 0.4;
        CIELO = 1.02 * queda;
        SOL = 1.02 - CIELO;
        ['muro', 'cal', 'nicho', 'acento'].forEach(function (c) { color[c] = color[c].map(function (v) { return Math.min(v, 0.82); }); });      // ni el revoque más blanco devuelve toda la luz
        var piso = parseFloat(getComputedStyle(espacios[0].el).paddingBottom);
        ojo = (H - piso) / U - ALTO / 2;
        function Y(px) { return ojo + ALTO / 2 - px / U; }
        var techo = ojo + ALTO / 2, arriba = techo + 1.6, n = espacios.length;

        for (var i = -1; i <= n; i++) {
            var cx = i * paso, x0 = cx - paso / 2, x1 = cx + paso / 2, e = espacios[i], par = i % 2 === 0, muro = par ? color.muro : color.cal;
            var vano = null;
            if (e && e.foto) {
                e.foto.parentNode.style.transform = '';      // al reconstruir, sin el corrimiento de la caminata
                var r = local(e.foto.parentNode, e.el.getBoundingClientRect());
                if (e.recorte === undefined) { e.recorte = recortar(e.foto); e.textura = textura(e.recorte ? e.recorte.lienzo : lienzoDe(e.foto)); render.initTexture(e.textura); }
                e.el.classList.toggle('at-espacio--lamina', !e.recorte);
                if (!e.recorte) vano = { x0: cx + (r.x - W / 2) / U, x1: cx + (r.x + r.w - W / 2) / U, y0: Y(r.y + r.h), y1: Y(r.y), hondo: HONDO_VANO };
                else {
                    // El producto, al tamaño más grande que entra en el lugar que le da el CSS
                    var m = e.recorte.m, pw = m.der - m.izq, ph = m.inf - m.sup, k = Math.min(r.w / pw, r.h / ph), f = factor(PRODUCTO_Z);
                    var u = k / U / f, px = cx + (r.x + r.w / 2 - W / 2) / U / f, py = ojo + (Y(r.y + r.h) - ojo) / f, an = pw * u;
                    var lw = e.recorte.lienzo.width * u, lh = e.recorte.lienzo.height * u;
                    var mx = px + (e.recorte.lienzo.width / 2 - (m.izq + m.der) / 2) * u, my = py + (m.inf - e.recorte.lienzo.height / 2) * u;
                    var plano = new T.PlaneGeometry(lw, lh);
                    var mat = new T.MeshLambertMaterial({ map: e.textura, emissiveMap: e.textura, emissive: 0xffffff, emissiveIntensity: 0.78, color: 0x9a9a9a, transparent: true, depthWrite: false });
                    var prod = agregar(new T.Mesh(plano, mat));
                    prod.position.set(mx, my, PRODUCTO_Z);
                    prod.renderOrder = 3;
                    [-0.17, 0, 0.17].forEach(function (z) {      // tres siluetas que solo dan sombra: así tiene cuerpo
                        var s = agregar(new T.Mesh(new T.PlaneGeometry(lw, lh), new T.MeshLambertMaterial({ map: e.textura, alphaTest: 0.5, colorWrite: false, depthWrite: false })));
                        s.position.set(mx, my, PRODUCTO_Z + z);
                        s.castShadow = true;
                    });
                    var ap = agregar(new T.Mesh(new T.PlaneGeometry(an * 1.08, 0.62), new T.MeshLambertMaterial({ map: sombraApoyo(), transparent: true, depthWrite: false })));
                    ap.rotation.x = -Math.PI / 2;
                    ap.position.set(px, py + 0.004, PRODUCTO_Z);
                    ap.renderOrder = 2;
                    var placa = e.el.querySelector('.at-placa'), medio = Math.max(an * 0.56, placa ? (placa.firstElementChild.offsetWidth * placa.children.length + 90) / U / factor(PIE_FRENTE) / 2 : 0, 0.5);
                    medio = Math.min(medio, r.w / U / factor(PIE_FRENTE) / 2 * 1.02);
                    caja(i, [px - medio, 0, PIE_ATRAS], [px + medio, py, PIE_FRENTE], par ? color.cal : color.muro, null, 0.11);
                    // El precio va escrito en el medio del frente del pie
                    if (placa) placa.style.translate = ((px - cx) * U * factor(PIE_FRENTE) + W / 2 - placa.offsetLeft - placa.offsetWidth / 2).toFixed(1) + 'px ' + (H / 2 - (py / 2 - ojo) * U * factor(PIE_FRENTE) - placa.offsetTop - placa.offsetHeight / 2).toFixed(1) + 'px';
                    // Sobre un muro muy oscuro el producto no se vería: atrás se abre un hueco claro.
                    if (claridad(muro) < 0.1) vano = { x0: cx + (r.x - W / 2) / U, x1: cx + (r.x + r.w - W / 2) / U, y0: Y(r.y + r.h) - 0.1, y1: Y(r.y) + 0.06, hondo: 0.4, fondo: color.cal };
                }
            }
            if (vano) {
                var z = -vano.hondo, grueso = z - 0.12;
                caja(i, [x0, 0, grueso], [vano.x0, arriba, 0], muro, ['z+', 'x+']);
                caja(i, [vano.x1, 0, grueso], [x1, arriba, 0], muro, ['z+', 'x-']);
                caja(i, [vano.x0, 0, grueso], [vano.x1, vano.y0, 0], muro, ['z+', 'y+']);
                caja(i, [vano.x0, vano.y1, grueso], [vano.x1, arriba, 0], muro, ['z+', 'y-']);
                if (vano.fondo) caja(i, [vano.x0, vano.y0, grueso], [vano.x1, vano.y1, z], vano.fondo, ['z+']);
                else {
                    var vw = vano.x1 - vano.x0, vh = vano.y1 - vano.y0, g = new T.PlaneGeometry(vw, vh), im = e.textura.image, rel = (im.width / im.height) / (vw / vh), uv = g.attributes.uv;
                    for (var q = 0; q < uv.count; q++) { if (rel > 1) uv.setX(q, 0.5 + (uv.getX(q) - 0.5) / rel); else uv.setY(q, 0.5 + (uv.getY(q) - 0.5) * rel); }
                    var ventana = agregar(new T.Mesh(g, new T.MeshLambertMaterial({ map: e.textura, emissiveMap: e.textura, emissive: 0xffffff, emissiveIntensity: 0.7, color: 0x8c8c8c })));
                    ventana.position.set((vano.x0 + vano.x1) / 2, (vano.y0 + vano.y1) / 2, z);
                    ventana.receiveShadow = true;
                }
            } else caja(i, [x0, 0, -0.2], [x1, arriba, 0], muro, ['z+']);
            caja(i, [x0, -0.2, -0.2], [x1, 0, DIST - 1], color.nicho, ['y+'], 0.26);
            caja(i, [x0, techo + 0.02, 0], [x1, techo + 0.5, 0.5], color.cal, ['y-', 'z+'], 0.4);      // la viga de la cabecera
            // El tabique que separa este espacio del anterior: unos llegan al techo y otros no
            if (i >= 0) caja(i, [x0 - GROSOR / 2, 0, 0], [x0 + GROSOR / 2, par ? arriba : ojo + 0.95, HONDO_TABIQUE], color.acento, null, 0.16);
        }
        for (i = -1; i <= n; i++) horno.vecinas[i] = cajas.filter(function (c) { return Math.abs(c.tramo - i) < 2; });

        render.setPixelRatio(detalle);
        render.setSize(W, H, false);
        camara.aspect = W / H;
        camara.updateProjectionMatrix();
        var lado = W < 700 ? 1024 : 2048, s = sol.shadow;
        if (s.mapSize.x !== lado) { s.mapSize.set(lado, lado); if (s.map) { s.map.dispose(); s.map = null; } }
        s.camera.left = -(s.camera.right = ancho / 2 + 2.4);
        s.camera.bottom = -(s.camera.top = 3.9);
        s.camera.updateProjectionMatrix();
        hornear(45);
    }

    /* ── Dibujo ─────────────────────────────────────────────────────── */
    // camX en espacios; hora de 0 a 1 (avance del recorrido); alba de 0 a 1 (la entrada); lado: -1 a 1 (el puntero)
    function dibujar(camX, hora, alba, lado) {
        var x = camX * paso, az = -48 + hora * 26 + lado * 5 - (1 - alba) * 34, el = 37 + hora * 13 - (1 - alba) * 22;
        var d = hacia(az, el), normal = hacia(-48 + hora * 26, 37 + hora * 13);
        camara.position.set(x, ojo, DIST);
        camara.lookAt(x, ojo, 0);
        sol.target.position.set(x, 1.5, 0);
        sol.position.set(x + d[0] * 12, 1.5 + d[1] * 12, d[2] * 12);
        sol.intensity = Math.PI * SOL / normal[2] * (0.25 + 0.75 * alba);
        sol.color.setRGB(1.01, 0.99 - hora * 0.02, 0.955 - hora * 0.07, T.SRGBColorSpace);
        render.render(escena, camara);
    }

    return {
        lienzo: lienzo,
        construir: construir,
        dibujar: dibujar,
        hornear: hornear,
        factorPlaca: factor(PIE_FRENTE),
        factorFoto: factor(PRODUCTO_Z),
        factorTabique: factor(HONDO_TABIQUE),
        aliviar: function () { if (detalle <= 1) return false; detalle = Math.max(1, detalle * 0.7); render.setPixelRatio(detalle); render.setSize(W, H, false); return true; },
        soltar: function () { render.dispose(); lienzo.remove(); },
    };
};
