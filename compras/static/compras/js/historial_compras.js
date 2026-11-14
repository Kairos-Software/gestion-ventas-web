/**
 * historial_compras.js
 * Módulo principal del historial de compras.
 * Orquesta fetch, render de lista, acordeón y acciones simples (anular/eliminar).
 *
 * Depende de (cargar en este orden):
 *   1. historial_utils.js
 *   2. historial_docs.js
 *   3. historial_compras.js  ← este archivo
 */
'use strict';

/* ════════════════════════════════════════════════════════════════
   ESTADO
════════════════════════════════════════════════════════════════ */
let currentPage    = 1;
let currentFilters = {};
let lastData       = null;

window._currentPage = currentPage;

/* ════════════════════════════════════════════════════════════════
   DOM
════════════════════════════════════════════════════════════════ */
const listaContainer = document.getElementById('listaContainer');
const paginacion     = document.getElementById('paginacion');
const btnAnterior    = document.getElementById('btnAnterior');
const btnSiguiente   = document.getElementById('btnSiguiente');
const pagInfo        = document.getElementById('pagInfo');
const resumenBar     = document.getElementById('resumenBar');
const resumenTotal   = document.getElementById('resumenTotal');
const resumenPag     = document.getElementById('resumenPag');
const resumenMonto   = document.getElementById('resumenMonto');

const filtroQ        = document.getElementById('filtroQ');
const filtroEstado   = document.getElementById('filtroEstado');
const filtroMedioPago= document.getElementById('filtroMedioPago');
const filtroDesde    = document.getElementById('filtroDesde');
const filtroHasta    = document.getElementById('filtroHasta');
const btnFiltrar     = document.getElementById('btnFiltrar');
const btnLimpiar     = document.getElementById('btnLimpiar');

/* ════════════════════════════════════════════════════════════════
   ACCIONES SIMPLES
════════════════════════════════════════════════════════════════ */
function accionAnular(pk, numero) {
    abrirModal({
        icon: `<svg width="28" height="28" viewBox="0 0 28 28" fill="none">
                   <circle cx="14" cy="14" r="12" stroke="var(--warning)" stroke-width="1.6"/>
                   <path d="M14 8V15" stroke="var(--warning)" stroke-width="1.8" stroke-linecap="round"/>
                   <circle cx="14" cy="19" r="1.2" fill="var(--warning)"/>
               </svg>`,
        title:        `Anular ${numero}`,
        body:         'Esta compra está confirmada. Al anularla se revertirá el stock de todos sus ítems. Luego podrás editarla y volver a confirmarla.',
        confirmLabel: 'Sí, anular',
        confirmClass: 'modal-btn-warning',
        onConfirm: () => {
            postAccion(
                HISTORIAL_URLS.anular,
                { pk },
                () => { mostrarToastExito(`Compra ${numero} anulada. Stock revertido.`); fetchCompras(currentPage); },
                msg => mostrarToastError(msg)
            );
        },
    });
}

/** Editar una compra anulada: reabrirla como borrador (no toca ítems, no
 *  revive stock/caja — ver Compra.reactivar()) y mandar al carrito para
 *  editarla ahí como una compra nueva, en vez de duplicar acá la lógica
 *  de armar carrito con un editor aparte. */
function accionEditar(pk, numero) {
    abrirModal({
        icon: `<svg width="28" height="28" viewBox="0 0 28 28" fill="none">
                   <path d="M18 6L22 10L9 23H5V19L18 6Z" stroke="var(--brand-blue,#2563eb)" stroke-width="1.6"
                         stroke-linecap="round" stroke-linejoin="round"/>
               </svg>`,
        title:        `Editar ${numero}`,
        body:         'Se va a reabrir como borrador y te vamos a llevar al carrito para editarla, igual que una compra nueva.',
        confirmLabel: 'Sí, editar',
        onConfirm: () => {
            postAccion(
                HISTORIAL_URLS.reactivar,
                { pk },
                () => { window.location.href = HISTORIAL_URLS.nuevaCompra + '?editar=' + pk; },
                msg => mostrarToastError(msg)
            );
        },
    });
}

function accionEliminar(pk, numero, revierteStock) {
    abrirModal({
        icon: `<svg width="28" height="28" viewBox="0 0 28 28" fill="none">
                   <circle cx="14" cy="14" r="12" stroke="var(--danger)" stroke-width="1.6"/>
                   <path d="M9 9L19 19M19 9L9 19" stroke="var(--danger)" stroke-width="1.8" stroke-linecap="round"/>
               </svg>`,
        title:        `Eliminar ${numero}`,
        body:         '¿Estás seguro? Esta acción no se puede deshacer.',
        warning:      revierteStock
            ? 'Esta compra está confirmada. Al eliminarla se revertirá el stock de todos sus ítems.'
            : null,
        confirmLabel: 'Sí, eliminar',
        confirmClass: 'modal-btn-danger',
        onConfirm: () => {
            postAccion(
                HISTORIAL_URLS.eliminar,
                { pk },
                (data) => {
                    const msg = data.stock_revertido
                        ? `Compra ${numero} eliminada. Stock revertido.`
                        : `Compra ${numero} eliminada.`;
                    mostrarToastExito(msg);
                    fetchCompras(currentPage);
                },
                msg => mostrarToastError(msg)
            );
        },
    });
}

/* ════════════════════════════════════════════════════════════════
   BUILD HTML — vista de solo lectura
════════════════════════════════════════════════════════════════ */
function buildItemsHTML(items) {
    if (!items || !items.length) {
        return '<p style="color:var(--text-muted);font-size:0.85rem;margin:0.5rem 0 0;">Sin ítems registrados.</p>';
    }

    const filas = items.map(item => {
        const urlProducto  = `${HISTORIAL_URLS.productos}?q=${encodeURIComponent(item.producto_nombre)}`;
        const productoLink = `
            <a href="${urlProducto}" target="_blank" rel="noopener" class="link-externo">
                ${_esc(item.producto_display)} ${iconExterna()}
            </a>
            <span style="font-size:0.72rem;color:var(--text-muted);display:block;margin-top:1px;">
                ${_esc(item.producto_cod)}
            </span>`;

        // Combinación de variantes
        let combinacionCell;
        if (item.tiene_combinacion) {
            combinacionCell = `<span class="combinacion-badge">${_esc(item.combinacion_descripcion)}</span>`;
        } else {
            combinacionCell = `<span style="color:var(--text-muted);font-size:0.8rem;">—</span>`;
        }

        const urlProveedor  = item.proveedor_pk
            ? `${HISTORIAL_URLS.proveedores}?q=${encodeURIComponent(item.proveedor)}` : null;
        const proveedorCell = urlProveedor
            ? `<a href="${urlProveedor}" target="_blank" rel="noopener" class="link-externo">
                   ${_esc(item.proveedor)} ${iconExterna()}
               </a>`
            : `<span style="color:var(--text-muted);">${_esc(item.proveedor) || '—'}</span>`;

        const descuento = parseFloat(item.descuento_pct) > 0
            ? `<span class="descuento-tag" title="${item.lista_descuento_nombre ? 'Lista: ' + _esc(item.lista_descuento_nombre) : 'Descuento manual'}">&nbsp;-${item.descuento_pct}%${item.lista_descuento_nombre ? ` (${_esc(item.lista_descuento_nombre)})` : ''}</span>`
            : '';

        return `
        <tr>
            <td>${productoLink}</td>
            <td>${combinacionCell}</td>
            <td>${proveedorCell}</td>
            <td style="text-align:right;">${parseFloat(item.cantidad).toLocaleString('es-AR')}</td>
            <td style="text-align:right;">
                ${formatMoney(item.costo_unitario, 4)}
                <span class="moneda-badge">${_esc(item.moneda)}</span>
                ${descuento}
            </td>
            <td style="text-align:right;font-weight:600;">${formatMoney(item.subtotal)}</td>
            <td style="color:var(--text-muted);">${_esc(item.condicion_pago)}</td>
            <td style="color:var(--text-muted);font-size:0.8rem;">${_esc(item.referencia) || '—'}</td>
        </tr>`;
    }).join('');

    return `
    <table class="items-table">
        <thead>
            <tr>
                <th>Producto</th>
                <th>Combinación</th>
                <th>Proveedor</th>
                <th style="text-align:right;">Cantidad</th>
                <th style="text-align:right;">Costo unit.</th>
                <th style="text-align:right;">Subtotal</th>
                <th>Cond. pago</th>
                <th>Referencia</th>
            </tr>
        </thead>
        <tbody>${filas}</tbody>
    </table>`;
}

function buildAccionesHTML(c) {
    const btns = [];

    if (c.puede_anular) {
        btns.push(`
            <button class="btn-accion btn-accion--warning"
                    data-accion="anular" data-pk="${c.pk}" data-numero="${_esc(c.numero)}">
                ${iconAnular()} Anular
            </button>`);
    }
    if (c.puede_editar) {
        btns.push(`
            <button class="btn-accion btn-accion--blue"
                    data-accion="editar" data-pk="${c.pk}" data-numero="${_esc(c.numero)}">
                ${iconEditar()} Editar
            </button>`);
    }
    if (c.puede_eliminar) {
        btns.push(`
            <button class="btn-accion btn-accion--danger"
                    data-accion="eliminar" data-pk="${c.pk}" data-numero="${_esc(c.numero)}"
                    data-revierte="${c.eliminar_revierte_stock ? '1' : '0'}">
                ${iconEliminar()} Eliminar
            </button>`);
    }

    return btns.length
        ? `<div class="acciones-compra">${btns.join('')}</div>`
        : '';
}

/** Detalle extra de una línea de pago: el vínculo con la Deuda o el/los
 *  cheque(s) que generó, si corresponde (plan de cuotas, saldo
 *  pendiente, estado) — antes esta información se perdía por completo. */
function buildPagoExtraHTML(p) {
    const partes = [];
    if (p.deuda) {
        const d = p.deuda;
        const cuotasTxt = d.modo_cuotas === 'libre' ? 'cuotas libres' : `${d.cantidad_cuotas} cuotas`;
        partes.push(`deuda (${_esc(cuotasTxt)}, ${_esc(d.estado_label)}, saldo ${formatMoney(d.saldo_pendiente)})`);
    }
    if (p.cheques && p.cheques.length) {
        p.cheques.forEach(ch => {
            partes.push(`cheque ${_esc(ch.numero_cheque || 's/n')} (${_esc(ch.estado_label)}, paga ${_esc(ch.fecha_cobro)})`);
        });
    }
    return partes.length ? ` <span class="mp-badge-extra">— ${partes.join(' · ')}</span>` : '';
}

/** Un badge por línea de pago: "Efectivo" o el nombre de la cuenta real. */
function buildPagosCompraHTML(c) {
    if (!c.pagos || !c.pagos.length) return '';
    return `<div class="detalle-pagos">${c.pagos.map(p => {
        const etiqueta = p.medio === 'efectivo' ? 'Efectivo' : (p.cuenta || p.medio_label);
        return `<span class="pago-badge">${_esc(etiqueta)}: ${formatMoney(p.monto)}</span>${buildPagoExtraHTML(p)}`;
    }).join(' ')}</div>`;
}

function buildCompraHTML(c) {
    return `
    <div class="compra-row" data-pk="${c.pk}">
        <div class="compra-cabecera">
            <span class="compra-numero">${_esc(c.numero)}</span>
            <span class="compra-fecha">${_esc(c.fecha)}</span>
            <span class="compra-comprobante">${c.numero_comprobante ? 'Comprobante: ' + _esc(c.numero_comprobante) : ''}</span>
            <div class="compra-cab-meta">
                ${c.notas ? `<span class="compra-notas">${_esc(c.notas)}</span>` : ''}
                ${buildAdjIndicadorHTML(c)}
                <span class="compra-total">${formatMoney(c.total)}</span>
                <span class="badge-estado ${c.estado}">${_esc(c.estado_label)}</span>
                <svg class="compra-toggle" width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <path d="M4 6L8 10L12 6" stroke="currentColor" stroke-width="1.5"
                          stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
            </div>
        </div>
        <div class="compra-detalle">
            <p class="detalle-titulo">
                ${c.items_count} ítem${c.items_count !== 1 ? 's' : ''}
            </p>
            ${buildPagosCompraHTML(c)}
            ${buildItemsHTML(c.items)}
            <div class="detalle-footer">
                <span class="compra-notas-detalle">${c.notas ? _esc(c.notas) : ''}</span>
                <div class="detalle-footer-right">
                    <span style="color:var(--text-muted);font-size:0.82rem;">
                        Registrado por <strong>${_esc(c.creado_por)}</strong>
                    </span>
                    <span style="color:var(--text-muted);">·</span>
                    <span style="font-size:0.875rem;color:var(--text-muted);">Total:</span>
                    <strong>${formatMoney(c.total)}</strong>
                </div>
            </div>
            ${buildDocumentosHTML(c)}
            ${buildAccionesHTML(c)}
        </div>
    </div>`;
}

/* ════════════════════════════════════════════════════════════════
   RENDER
════════════════════════════════════════════════════════════════ */
function renderLista(data) {
    lastData = data;

    if (!data.results || !data.results.length) {
        listaContainer.innerHTML = `
        <div class="empty-state">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none">
                <path d="M3 3H5L6.68 12.39C6.77 12.83 7.16 13.14 7.61 13.14H15.5
                         C15.95 13.14 16.33 12.83 16.42 12.39L18 5H5"
                      stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
                <circle cx="8.5" cy="18" r="1.5" stroke="currentColor" stroke-width="1.3"/>
                <circle cx="15.5" cy="18" r="1.5" stroke="currentColor" stroke-width="1.3"/>
            </svg>
            <p>No se encontraron compras con los filtros aplicados.</p>
        </div>`;
        paginacion.style.display = 'none';
        resumenBar.style.display = 'none';
        return;
    }

    listaContainer.innerHTML = `
    <div class="compras-lista">
        ${data.results.map(buildCompraHTML).join('')}
    </div>`;

    // Acordeón
    listaContainer.querySelectorAll('.compra-cabecera').forEach(cab => {
        cab.addEventListener('click', e => {
            // No colapsar si se hizo click en un botón de acción
            if (e.target.closest('.btn-accion')) return;
            cab.closest('.compra-row').classList.toggle('open');
        });
    });

    // Botones de acción
    listaContainer.querySelectorAll('.btn-accion').forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            const accion   = btn.dataset.accion;
            const pk       = parseInt(btn.dataset.pk, 10);
            const numero   = btn.dataset.numero;
            const revierte = btn.dataset.revierte === '1';

            if (accion === 'anular')   accionAnular(pk, numero);
            if (accion === 'eliminar') accionEliminar(pk, numero, revierte);
            if (accion === 'editar')   accionEditar(pk, numero);
        });
    });

    // Paginación
    const totalPages             = Math.ceil(data.total / data.page_size) || 1;
    pagInfo.textContent          = `Página ${data.page} de ${totalPages}`;
    btnAnterior.disabled         = !data.has_prev;
    btnSiguiente.disabled        = !data.has_next;
    paginacion.style.display     = data.total > data.page_size ? 'flex' : 'none';

    // Resumen
    resumenTotal.textContent     = data.total;
    resumenPag.textContent       = `${data.page} / ${totalPages}`;
    resumenMonto.textContent     = formatMoney(data.suma_total);
    resumenBar.style.display     = 'flex';
}

/* ════════════════════════════════════════════════════════════════
   FETCH
════════════════════════════════════════════════════════════════ */
function fetchCompras(page) {
    currentPage             = page || 1;
    window._currentPage     = currentPage;

    listaContainer.innerHTML = `
    <div class="loading-state">
        <span class="spinner"></span> Cargando…
    </div>`;
    paginacion.style.display = 'none';
    resumenBar.style.display = 'none';

    const params = new URLSearchParams({ page: currentPage });
    if (currentFilters.q)           params.set('q',           currentFilters.q);
    if (currentFilters.estado)      params.set('estado',      currentFilters.estado);
    if (currentFilters.medio_pago)  params.set('medio_pago',  currentFilters.medio_pago);
    if (currentFilters.fecha_desde) params.set('fecha_desde', currentFilters.fecha_desde);
    if (currentFilters.fecha_hasta) params.set('fecha_hasta', currentFilters.fecha_hasta);

    fetch(`${HISTORIAL_URLS.listar}?${params.toString()}`)
        .then(r => { if (!r.ok) throw new Error(); return r.json(); })
        .then(data => renderLista(data))
        .catch(() => {
            listaContainer.innerHTML = `
            <div class="empty-state"><p>Error al cargar las compras. Intentá de nuevo.</p></div>`;
        });
}

/* ════════════════════════════════════════════════════════════════
   FILTROS
════════════════════════════════════════════════════════════════ */
function aplicarFiltros() {
    currentFilters = {
        q:           filtroQ.value.trim(),
        estado:      filtroEstado.value,
        medio_pago:  filtroMedioPago ? filtroMedioPago.value : '',
        fecha_desde: filtroDesde.value,
        fecha_hasta: filtroHasta.value,
    };
    fetchCompras(1);
}

btnFiltrar.addEventListener('click', aplicarFiltros);
filtroQ.addEventListener('keydown', e => { if (e.key === 'Enter') aplicarFiltros(); });
btnLimpiar.addEventListener('click', () => {
    filtroQ.value = filtroEstado.value = filtroDesde.value = filtroHasta.value = '';
    if (filtroMedioPago) filtroMedioPago.value = '';
    currentFilters = {};
    fetchCompras(1);
});

btnAnterior.addEventListener('click',  () => { if (currentPage > 1)              fetchCompras(currentPage - 1); });
btnSiguiente.addEventListener('click', () => { if (lastData && lastData.has_next) fetchCompras(currentPage + 1); });

/* ════════════════════════════════════════════════════════════════
   INIT
════════════════════════════════════════════════════════════════ */
fetchCompras(1);