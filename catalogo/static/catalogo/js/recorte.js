/* Recorta un producto fotografiado sobre fondo blanco (lo usan las portadas en 3D de Atrio y Ronda).
   Vacía el fondo desde los bordes, así lo blanco del propio producto no se pierde, y la sombra que
   trae la foto en el apoyo. Devuelve { lienzo, m: los bordes del producto } o null si la foto tiene
   fondo propio. */
window.recortarProducto = function (img) {
    'use strict';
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
};
