/* Plantilla Imprenta: recorta el fondo claro de una foto de producto (Web Worker).
   Recibe los píxeles con un borde blanco de `aire`; responde 'llena' si la foto
   tiene fondo propio, o los píxeles de la silueta con un borde parejo. */
'use strict';
var CIERRE = 7, MARGEN = 4, RADIO = 3;

function distancias(dentro, A, B) {   // distancia de cada celda a la más cercana con dentro=1
    var d = new Float32Array(A * B), i, x, y, R = 1.414;
    for (i = 0; i < d.length; i++) d[i] = dentro[i] ? 0 : 1e4;
    for (y = 0; y < B; y++) for (x = 0; x < A; x++) {
        i = y * A + x;
        if (x) d[i] = Math.min(d[i], d[i - 1] + 1);
        if (y) {
            d[i] = Math.min(d[i], d[i - A] + 1);
            if (x) d[i] = Math.min(d[i], d[i - A - 1] + R);
            if (x < A - 1) d[i] = Math.min(d[i], d[i - A + 1] + R);
        }
    }
    for (y = B - 1; y >= 0; y--) for (x = A - 1; x >= 0; x--) {
        i = y * A + x;
        if (x < A - 1) d[i] = Math.min(d[i], d[i + 1] + 1);
        if (y < B - 1) {
            d[i] = Math.min(d[i], d[i + A] + 1);
            if (x < A - 1) d[i] = Math.min(d[i], d[i + A + 1] + R);
            if (x) d[i] = Math.min(d[i], d[i + A - 1] + R);
        }
    }
    return d;
}

function alisar(d, A, B) {   // promedio de vecinos: el contorno queda como cortado a tijera
    var largo = RADIO * 2 + 1, sale = new Float32Array(d.length), i, j, s;
    for (j = 0; j < B; j++) for (i = 0, s = 0; i < A + RADIO; i++) {
        s += d[j * A + Math.min(i, A - 1)] - (i >= largo ? d[j * A + i - largo] : 0);
        if (i >= RADIO) sale[j * A + i - RADIO] = s / Math.min(largo, i + 1);
    }
    return sale;
}

function girar(d, A, B) {
    var g = new Float32Array(d.length);
    for (var y = 0; y < B; y++) for (var x = 0; x < A; x++) g[x * B + y] = d[y * A + x];
    return g;
}

function troquelar(p, A, B, aire) {
    var T = A * B, fondo = new Uint8Array(T), a = A - aire * 2, b = B - aire * 2, i;
    function claro(k) {
        k *= 4;
        var r = p[k], g = p[k + 1], z = p[k + 2], menor = Math.min(r, g, z);
        return menor > 236 && Math.max(r, g, z) - menor < 14;
    }
    function en(x, y) { return (y + aire) * A + x + aire; }
    var borde = [];
    for (i = 0; i < a; i++) borde.push(en(i, 0), en(i, b - 1));
    for (i = 0; i < b; i++) borde.push(en(0, i), en(a - 1, i));
    // El producto puede tocar un borde: mandan las esquinas.
    if ([en(0, 0), en(a - 1, 0), en(0, b - 1), en(a - 1, b - 1)].filter(claro).length < 3) return 'llena';
    if (borde.filter(claro).length / borde.length < 0.35) return 'llena';

    var cola = new Int32Array(T), cabeza = 0, fin = 1;   // el fondo es lo claro que se toca con el borde
    fondo[0] = 1;
    function probar(k) { if (!fondo[k] && claro(k)) { fondo[k] = 1; cola[fin++] = k; } }
    while (cabeza < fin) {
        var k = cola[cabeza++], x = k % A;
        if (x) probar(k - 1);
        if (x < A - 1) probar(k + 1);
        if (k >= A) probar(k - A);
        if (k < T - A) probar(k + A);
    }
    // Motas sueltas del papel fotográfico: solo queda lo que tiene tamaño de producto
    var isla = new Int32Array(T), tamanos = [0], mayor = 0;
    for (i = 0; i < T; i++) {
        if (fondo[i] || isla[i]) continue;
        var n = tamanos.length, q = 0, m = 1;
        isla[i] = n;
        cola[0] = i;
        while (q < m) {
            var c = cola[q++], cx = c % A;
            [cx ? c - 1 : -1, cx < A - 1 ? c + 1 : -1, c - A, c + A].forEach(function (v) { if (v >= 0 && v < T && !fondo[v] && !isla[v]) { isla[v] = n; cola[m++] = v; } });
        }
        tamanos.push(m);
        mayor = Math.max(mayor, m);
    }
    // Cerrar entradas angostas (productos blancos) y dejar un borde parejo
    var celdas = new Uint8Array(T), d;
    for (i = 0; i < T; i++) celdas[i] = fondo[i] || tamanos[isla[i]] < mayor * 0.004 ? 0 : 1;
    d = distancias(celdas, A, B);
    for (i = 0; i < T; i++) celdas[i] = d[i] > CIERRE + MARGEN ? 1 : 0;
    d = distancias(celdas, A, B);
    for (i = 0; i < T; i++) d[i] = Math.min(d[i], 24);
    for (i = 0; i < 2; i++) d = girar(alisar(girar(alisar(d, A, B), A, B), B, A), B, A);
    for (i = 0; i < T; i++) {
        p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = 255;
        p[i * 4 + 3] = Math.max(0, Math.min(1, (d[i] - CIERRE + 0.75) / 1.5)) * 255;
    }
    return p.buffer;
}

self.onmessage = function (e) {
    var m = e.data, r = troquelar(new Uint8ClampedArray(m.pixeles), m.ancho, m.alto, m.aire);
    if (r === 'llena') self.postMessage(r); else self.postMessage(r, [r]);
};
