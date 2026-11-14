/**
 * historial_docs.js
 * Comprobantes adjuntos (foto o PDF de la factura, remito, recibo…) en el
 * historial de compras.
 *
 * Se adjuntan y se quitan directo, con la compra en cualquier estado: no
 * tocan stock ni caja, así que no hace falta anular ni editar la compra.
 * Solo se muestran los controles si el usuario puede adjuntar
 * (compra.puede_adjuntar, calculado en el server — el endpoint vuelve a
 * chequearlo).
 *
 * Depende de: historial_utils.js (_esc, iconDoc, abrirModal,
 *             mostrarToastExito/Error)
 * Usa:        HISTORIAL_URLS.documentoSubir / documentoEliminar, CSRF_TOKEN
 */
'use strict';

const DOC_EXT       = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'pdf'];
const DOC_MAX_BYTES = 10 * 1024 * 1024;
const DOC_TIPOS     = [['factura', 'Factura'], ['remito', 'Remito'], ['recibo', 'Recibo'], ['otro', 'Otro']];

function iconClip(size) {
    const s = size || 14;
    return `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M10.5 4.5L5.4 9.6a1.4 1.4 0 0 0 2 2l5.3-5.3a2.8 2.8 0 0 0-4-4L3.3 7.7a4.2 4.2 0 0 0 6 6L13.5 9.5"
              stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
}

function _iconPdf() {
    return `<svg width="20" height="20" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M4 2H11L15 6V16H4V2Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M11 2V6H15" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M6 9.5H12M6 12H9.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>`;
}

/* ════════════════════════════════════════════════════════════════
   HTML
════════════════════════════════════════════════════════════════ */
/** Indicador de la cabecera (fila cerrada): cuántos comprobantes tiene. */
function buildAdjIndicadorHTML(c) {
    const n = (c.documentos || []).length;
    return `<span class="compra-adj-ind" data-adj-ind="${c.pk}" ${n ? '' : 'hidden'}
                  title="${n === 1 ? '1 comprobante adjunto' : n + ' comprobantes adjuntos'}">
                ${iconClip(13)}<span data-adj-ind-n>${n}</span>
            </span>`;
}

function _docItemHTML(doc, puede) {
    const thumb = doc.es_imagen && doc.url
        ? `<img src="${_esc(doc.url)}" alt="" loading="lazy">`
        : _iconPdf();
    const quitar = puede
        ? `<button type="button" class="doc-btn-eliminar" data-doc-eliminar="${doc.pk}"
                   data-doc-nombre="${_esc(doc.nombre)}" aria-label="Quitar ${_esc(doc.nombre)}" title="Quitar">
               <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                   <path d="M2 2L10 10M10 2L2 10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
               </svg>
           </button>`
        : '';
    return `
    <div class="doc-item" data-doc-pk="${doc.pk}">
        <a href="${_esc(doc.url)}" target="_blank" rel="noopener" class="doc-link">
            <span class="doc-thumb">${thumb}</span>
            <span class="doc-texto">
                <span class="doc-nombre">${_esc(doc.nombre)}</span>
                <span class="doc-meta">
                    <span class="doc-tipo-badge">${_esc(doc.tipo_label)}</span>
                    <span class="doc-fecha">${_esc(doc.subido_el)}</span>
                </span>
                ${doc.descripcion ? `<span class="doc-descripcion">${_esc(doc.descripcion)}</span>` : ''}
            </span>
        </a>
        ${quitar}
    </div>`;
}

function _docVacioHTML(puede) {
    return puede
        ? '<p class="doc-vacio">Todavía no tiene la foto ni el PDF del comprobante.</p>'
        : '<p class="doc-vacio">Sin comprobantes adjuntos.</p>';
}

function buildDocumentosHTML(c) {
    const docs  = c.documentos || [];
    const puede = !!c.puede_adjuntar;
    const sugerido = c.tipo_doc_sugerido || 'otro';
    const opciones = DOC_TIPOS.map(([v, l]) =>
        `<option value="${v}"${v === sugerido ? ' selected' : ''}>${l}</option>`).join('');

    const subir = puede ? `
        <div class="doc-subir-wrap">
            <button type="button" class="doc-subir-btn" data-doc-elegir="${c.pk}">
                ${iconClip(15)} Adjuntar foto o PDF
            </button>
            <label class="doc-tipo-wrap">
                <span>Tipo</span>
                <select class="doc-tipo-select" data-doc-tipo>${opciones}</select>
            </label>
            <input type="file" data-doc-input accept="image/*,.pdf,application/pdf" multiple hidden>
            <span class="doc-subir-hint">Hasta 10 MB · también podés arrastrar el archivo acá</span>
        </div>` : '';

    return `
    <section class="docs-seccion${puede ? ' docs-seccion--editable' : ''}" data-docs-compra="${c.pk}"
             aria-label="Comprobantes adjuntos de ${_esc(c.numero)}">
        <div class="docs-header">
            ${iconClip(13)}
            <span>Comprobantes adjuntos</span>
            <span class="docs-count-badge" data-docs-count>${docs.length}</span>
        </div>
        <div class="docs-lista" data-docs-lista>
            ${docs.length ? docs.map(d => _docItemHTML(d, puede)).join('') : _docVacioHTML(puede)}
        </div>
        ${subir}
    </section>`;
}

/* ════════════════════════════════════════════════════════════════
   CONTADORES (sección + indicador de la cabecera)
════════════════════════════════════════════════════════════════ */
function _docsActualizarContadores(seccion) {
    const pk    = seccion.dataset.docsCompra;
    const lista = seccion.querySelector('[data-docs-lista]');
    const n     = lista.querySelectorAll('.doc-item:not(.doc-item--subiendo)').length;
    seccion.querySelector('[data-docs-count]').textContent = n;
    if (!lista.querySelector('.doc-item')) {
        lista.innerHTML = _docVacioHTML(seccion.classList.contains('docs-seccion--editable'));
    }
    const ind = document.querySelector(`[data-adj-ind="${pk}"]`);
    if (ind) {
        ind.hidden = n === 0;
        ind.querySelector('[data-adj-ind-n]').textContent = n;
        ind.title = n === 1 ? '1 comprobante adjunto' : `${n} comprobantes adjuntos`;
    }
}

/* ════════════════════════════════════════════════════════════════
   SUBIR
════════════════════════════════════════════════════════════════ */
async function _docsSubir(seccion, files) {
    const compraPk = seccion.dataset.docsCompra;
    const tipo     = seccion.querySelector('[data-doc-tipo]')?.value || 'otro';
    const lista    = seccion.querySelector('[data-docs-lista]');

    for (const file of files) {
        const ext = (file.name.split('.').pop() || '').toLowerCase();
        if (!DOC_EXT.includes(ext)) {
            mostrarToastError(`«${file.name}»: tiene que ser una foto (JPG, PNG, WEBP) o un PDF.`);
            continue;
        }
        if (file.size > DOC_MAX_BYTES) {
            mostrarToastError(`«${file.name}» pesa más de 10 MB.`);
            continue;
        }

        lista.querySelector('.doc-vacio')?.remove();
        const temp = document.createElement('div');
        temp.className = 'doc-item doc-item--subiendo';
        temp.innerHTML = `
            <span class="doc-link">
                <span class="doc-thumb"><span class="doc-spin" aria-hidden="true"></span></span>
                <span class="doc-texto">
                    <span class="doc-nombre">${_esc(file.name)}</span>
                    <span class="doc-meta">Guardando…</span>
                </span>
            </span>`;
        lista.appendChild(temp);

        const fd = new FormData();
        fd.append('compra_pk', compraPk);
        fd.append('archivo', file);
        fd.append('tipo', tipo);

        let data = null;
        let status = 0;
        try {
            const res = await fetch(HISTORIAL_URLS.documentoSubir, {
                method: 'POST', headers: { 'X-CSRFToken': CSRF_TOKEN }, body: fd,
            });
            status = res.status;
            try { data = await res.json(); } catch { /* respuesta no-JSON (ej. 413) */ }
        } catch { /* sin conexión */ }

        if (data && data.ok && data.documento) {
            temp.outerHTML = _docItemHTML(data.documento, true);
            mostrarToastExito(`«${data.documento.nombre}» adjuntado.`);
        } else {
            temp.remove();
            mostrarToastError((data && data.error)
                || (status === 413 ? `«${file.name}»: el servidor no acepta un archivo tan pesado.`
                    : `No se pudo adjuntar «${file.name}». Revisá la conexión e intentá de nuevo.`));
        }
        _docsActualizarContadores(seccion);
    }
}

/* ════════════════════════════════════════════════════════════════
   QUITAR
════════════════════════════════════════════════════════════════ */
function _docsQuitar(seccion, docPk, nombre) {
    abrirModal({
        icon: `<svg width="28" height="28" viewBox="0 0 28 28" fill="none">
                   <circle cx="14" cy="14" r="12" stroke="var(--danger)" stroke-width="1.6"/>
                   <path d="M9 9L19 19M19 9L9 19" stroke="var(--danger)" stroke-width="1.8" stroke-linecap="round"/>
               </svg>`,
        title:        'Quitar comprobante',
        body:         `Se borra «${nombre}» de esta compra. La compra en sí no cambia.`,
        confirmLabel: 'Sí, quitar',
        confirmClass: 'modal-btn-danger',
        onConfirm: () => {
            postAccion(
                HISTORIAL_URLS.documentoEliminar,
                { pk: docPk },
                () => {
                    seccion.querySelector(`.doc-item[data-doc-pk="${docPk}"]`)?.remove();
                    _docsActualizarContadores(seccion);
                    mostrarToastExito('Comprobante quitado.');
                },
                msg => mostrarToastError(msg)
            );
        },
    });
}

/* ════════════════════════════════════════════════════════════════
   EVENTOS — delegados en el contenedor de la lista (las filas se
   vuelven a dibujar en cada búsqueda / cambio de página).
════════════════════════════════════════════════════════════════ */
(function bindDocumentos() {
    const cont = document.getElementById('listaContainer');
    if (!cont) return;

    cont.addEventListener('click', e => {
        const elegir = e.target.closest('[data-doc-elegir]');
        if (elegir) {
            elegir.closest('.docs-seccion').querySelector('[data-doc-input]').click();
            return;
        }
        const quitar = e.target.closest('[data-doc-eliminar]');
        if (quitar) {
            e.preventDefault();
            _docsQuitar(quitar.closest('.docs-seccion'), parseInt(quitar.dataset.docEliminar, 10),
                        quitar.dataset.docNombre || 'el archivo');
        }
    });

    cont.addEventListener('change', e => {
        const input = e.target.closest('[data-doc-input]');
        if (!input) return;
        const files = Array.from(input.files || []);
        input.value = '';
        if (files.length) _docsSubir(input.closest('.docs-seccion'), files);
    });

    const conArchivos = e => Array.from((e.dataTransfer && e.dataTransfer.types) || []).includes('Files');
    cont.addEventListener('dragover', e => {
        const sec = e.target.closest('.docs-seccion--editable');
        if (!sec || !conArchivos(e)) return;
        e.preventDefault();
        sec.classList.add('docs-seccion--over');
    });
    cont.addEventListener('dragleave', e => {
        const sec = e.target.closest('.docs-seccion--editable');
        if (sec && !sec.contains(e.relatedTarget)) sec.classList.remove('docs-seccion--over');
    });
    cont.addEventListener('drop', e => {
        const sec = e.target.closest('.docs-seccion--editable');
        if (!sec || !conArchivos(e)) return;
        e.preventDefault();
        sec.classList.remove('docs-seccion--over');
        _docsSubir(sec, Array.from(e.dataTransfer.files || []));
    });
})();
