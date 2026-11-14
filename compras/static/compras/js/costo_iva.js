/**
 * costo_iva.js — costo que se precarga al agregar un producto a una compra
 * (Nueva compra y Factura inicial).
 *
 * Producto.costo_actual es el costo REAL que el sistema guardó del último
 * lote (compras.models._costo_para_lote): sin IVA si la empresa es
 * Responsable Inscripto (lo recupera), con IVA si no. En cambio, el costo
 * que se tipea en la compra se interpreta según el comprobante: Factura con
 * alícuota y el check "los costos ya incluyen IVA".
 *
 * Precargar costo_actual tal cual mezclaba las dos bases: sin tocar nada,
 * el costo del producto cambiaba un 21% en cada compra (en un Responsable
 * Inscripto con el check marcado bajaba: 1000 → 826,45 → 683,01 → …).
 *
 * precarga() es la inversa exacta de _costo_para_lote: devuelve el número
 * que, interpretado con la configuración actual del comprobante, vuelve a
 * dar costo_actual. Si no se toca, el costo del producto no cambia.
 */
(function () {
'use strict';

window.KaiCostoIva = {
    /**
     * @param {number|string} costoReal  Producto.costo_actual
     * @param {object} cfg
     *   discrimina:  true si el comprobante es una Factura que lleva IVA
     *   alicuota:    '21', '10.5', '0'…
     *   ivaIncluido: el check "los costos ya incluyen IVA"
     *   recuperaIva: la empresa es Responsable Inscripto
     */
    precarga(costoReal, { discrimina, alicuota, ivaIncluido, recuperaIva }) {
        const costo = parseFloat(costoReal) || 0;
        const alic = parseFloat(alicuota) || 0;
        if (!costo || !discrimina || !alic) return costo;
        const factor = 1 + alic / 100;
        if (recuperaIva) {
            // Se guarda el neto: neto = tipeado / factor (4 decimales). Con
            // el tipeado redondeado a 4 decimales la vuelta siempre es exacta.
            return redondear4(ivaIncluido ? costo * factor : costo);
        }
        if (ivaIncluido) return costo;   // se guarda el bruto = lo tipeado
        // Se guarda el bruto = tipeado × factor, redondeado a 4 decimales:
        // entre los netos de 4 decimales vecinos a costo/factor, el que
        // vuelve al costo (o el más cercano, si ninguno da exacto).
        const objetivo = Math.round(costo * 10000);
        const base = Math.round((costo / factor) * 10000);
        let mejor = base;
        for (const d of [0, 1, -1, 2, -2]) {
            const n = base + d;
            const diff = Math.abs(redondearPar(n * factor) - objetivo);
            if (diff < Math.abs(redondearPar(mejor * factor) - objetivo)) mejor = n;
            if (diff === 0) { mejor = n; break; }
        }
        return mejor / 10000;
    },
};

// Costo unitario con 4 decimales, como lo guarda el server.
function redondear4(v) { return Math.round(v * 10000) / 10000; }

// Redondeo "al par" en las mitades exactas: Decimal.quantize() del server
// usa ROUND_HALF_EVEN, Math.round redondea siempre para arriba.
function redondearPar(x) {
    const piso = Math.floor(x);
    if (Math.abs(x - piso - 0.5) < 1e-7) return piso % 2 === 0 ? piso : piso + 1;
    return Math.round(x);
}
})();
