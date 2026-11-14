/* caja/static/caja/js/inversiones.js — Finanzas → Inversiones (plazos fijos)
 *
 * El cálculo que se ve en el modal es solo una vista previa: el monto
 * real lo calcula y lo guarda el servidor (caja.models.PlazoFijo), con
 * la misma fórmula: monto × TNA / 100 × días / 365, al centavo.
 */
'use strict';

(function () {
    const CFG = window.INV_CONFIG;
    const lista = document.getElementById('invLista');
    if (!CFG || !lista) return;

    const resumenEl = document.getElementById('invResumen');
    const filtros = Array.from(document.querySelectorAll('.inv-filtro'));
    let estadoFiltro = 'vigentes';
    let plazos = [];

    // ── Formato ────────────────────────────────────────────────────
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
        }[c]));
    }
    function plata(v, moneda) {
        const n = parseFloat(v);
        const txt = `${n < 0 ? '−' : ''}$${KaiFormat.moneda(Math.abs(n))}`;
        return moneda && moneda !== 'ARS' ? `${txt} ${moneda}` : txt;
    }
    function fecha(iso) {
        if (!iso) return '';
        const [a, m, d] = iso.split('-');
        return `${d}/${m}/${a}`;
    }
    function sumarDias(iso, dias) {
        const [a, m, d] = iso.split('-').map(Number);
        const f = new Date(Date.UTC(a, m - 1, d + dias));
        return f.toISOString().slice(0, 10);
    }
    function dias(n) { return `${n} ${n === 1 ? 'día' : 'días'}`; }
    function redondear2(x) { return Math.round((x + Number.EPSILON) * 100) / 100; }

    // Los saldos del selector vienen con la página; después de confirmar o
    // eliminar se ajustan acá para que el aviso "no te alcanza" no mienta.
    function ajustarSaldo(pk, delta) {
        const c = (CFG.cuentas || []).find((x) => String(x.pk) === String(pk));
        if (c) c.saldo = String(redondear2(parseFloat(c.saldo) + delta));
    }

    // ── Carga ──────────────────────────────────────────────────────
    async function cargar() {
        let data;
        try {
            const resp = await fetch(`${CFG.urls.listar}?estado=${estadoFiltro}`, { cache: 'no-store' });
            data = await resp.json();
            if (!resp.ok || data.error) throw new Error(data.error || 'error');
        } catch (e) {
            lista.innerHTML = '<p class="inv-vacio">No se pudieron cargar los plazos fijos. Recargá la página para intentar de nuevo.</p>';
            return;
        }
        (data.acreditados_ahora || []).forEach((a) => {
            KaiToast.show(`Se cobró el plazo fijo ${a.numero}: volvieron ${plata(a.monto_a_cobrar, a.moneda)} a la cuenta.`, 'success', 7000);
        });
        plazos = data.results;
        renderResumen(data.resumen);
        renderLista();
    }

    // ── Resumen ────────────────────────────────────────────────────
    function renderResumen(resumen) {
        if (!resumen || !resumen.length) {
            resumenEl.hidden = true;
            resumenEl.innerHTML = '';
            return;
        }
        const variasMonedas = resumen.length > 1;
        resumenEl.innerHTML = resumen.map((r) => {
            const interesPendiente = parseFloat(r.a_cobrar) - parseFloat(r.invertido);
            const prox = r.proximo;
            let proxHtml = '<strong>—</strong><small>Sin plazos fijos vigentes</small>';
            if (prox) {
                const cuando = prox.dias_restantes <= 0 ? 'hoy'
                    : prox.dias_restantes === 1 ? 'mañana' : `en ${dias(prox.dias_restantes)}`;
                proxHtml = `<strong>${fecha(prox.fecha_vencimiento)}</strong>
                    <small>${cuando} · cobrás ${plata(prox.monto_a_cobrar, r.moneda)}</small>`;
            }
            return `
                <div class="inv-resumen-moneda">
                    ${variasMonedas ? `<div class="inv-resumen-moneda-label">${esc(r.label)}</div>` : ''}
                    <div class="inv-resumen-grid">
                        <div class="inv-resumen-item">
                            <span>Invertido ahora</span>
                            <strong>${plata(r.invertido, r.moneda)}</strong>
                            <small>${r.vigentes === 1 ? '1 plazo fijo vigente' : `${r.vigentes} plazos fijos vigentes`} · no disponible</small>
                        </div>
                        <div class="inv-resumen-item">
                            <span>Vuelve al vencer</span>
                            <strong>${plata(r.a_cobrar, r.moneda)}</strong>
                            <small>${interesPendiente > 0 ? `<span class="inv-gana">+${plata(interesPendiente, r.moneda)}</span> de intereses` : 'Capital más intereses'}</small>
                        </div>
                        <div class="inv-resumen-item">
                            <span>Próximo vencimiento</span>
                            ${proxHtml}
                        </div>
                        <div class="inv-resumen-item">
                            <span>Intereses ya cobrados</span>
                            <strong>${plata(r.intereses_cobrados, r.moneda)}</strong>
                            <small>De plazos fijos que ya vencieron</small>
                        </div>
                    </div>
                </div>`;
        }).join('');
        resumenEl.hidden = false;
    }

    // ── Lista ──────────────────────────────────────────────────────
    function badge(pf) {
        if (pf.estado === 'cobrado') return '<span class="inv-pf-badge inv-pf-badge--cobrado">Cobrado</span>';
        const n = pf.dias_restantes;
        if (n <= 0) return '<span class="inv-pf-badge inv-pf-badge--pronto">Vence hoy</span>';
        if (n === 1) return '<span class="inv-pf-badge inv-pf-badge--pronto">Vence mañana</span>';
        if (n <= 7) return `<span class="inv-pf-badge inv-pf-badge--pronto">Vence en ${dias(n)}</span>`;
        return '<span class="inv-pf-badge">Vigente</span>';
    }

    function progreso(pf) {
        const gana = `<span class="inv-gana">${plata(pf.interes, pf.moneda)}</span>`;
        if (pf.estado === 'cobrado') return `Cobrado el ${fecha(pf.fecha_vencimiento)} · ganaste ${gana}`;
        const inicio = pf.dias_transcurridos === 0 ? 'Empezó hoy' : `Día ${pf.dias_transcurridos} de ${pf.dias}`;
        const faltan = pf.dias_restantes <= 0 ? 'vence hoy' : `faltan ${dias(pf.dias_restantes)}`;
        return `${inicio} · ${faltan} · ganás ${gana}`;
    }

    function filaHtml(pf) {
        const avance = pf.estado === 'cobrado' ? 100 : Math.round((pf.dias_transcurridos / pf.dias) * 100);
        const textoAvance = pf.estado === 'cobrado'
            ? 'Plazo cumplido y cobrado'
            : `Avance del plazo: día ${pf.dias_transcurridos} de ${pf.dias}`;
        const detalleId = `invPfDetalle${pf.pk}`;
        return `
            <article class="inv-pf inv-pf--${pf.estado}" data-pk="${pf.pk}">
                <button type="button" class="inv-pf-main" aria-expanded="false" aria-controls="${detalleId}">
                    <span class="inv-pf-top">
                        <span class="inv-pf-cuenta">${esc(pf.cuenta_origen)}</span>
                        <span class="inv-pf-cond">${esc(pf.tna)}% TNA · ${dias(pf.dias)}</span>
                        <span class="inv-pf-numero">${esc(pf.numero)}</span>
                        ${badge(pf)}
                    </span>
                    <span class="inv-pf-track-row">
                        <span class="inv-pf-extremo">
                            <span class="inv-pf-extremo-label">Invertiste</span>
                            <strong>${plata(pf.monto, pf.moneda)}</strong>
                            <small>${fecha(pf.fecha_constitucion)}</small>
                        </span>
                        <span class="inv-pf-track" role="img" aria-label="${textoAvance}">
                            <span class="inv-pf-fill" style="--avance: ${avance}%"></span>
                        </span>
                        <span class="inv-pf-extremo inv-pf-extremo--fin">
                            <span class="inv-pf-extremo-label">${pf.estado === 'cobrado' ? 'Cobraste' : 'Cobrás'}</span>
                            <strong>${plata(pf.monto_a_cobrar, pf.moneda)}</strong>
                            <small>${pf.estado === 'cobrado' ? '' : 'vence '}${fecha(pf.fecha_vencimiento)}</small>
                        </span>
                    </span>
                    <span class="inv-pf-progreso d-block">${progreso(pf)}</span>
                </button>
                <div class="inv-pf-detalle" id="${detalleId}" hidden>
                    <dl class="inv-pf-datos">
                        <div><dt>Sale de</dt><dd>${esc(pf.cuenta_origen)}</dd></div>
                        <div><dt>Vuelve a</dt><dd>${pf.misma_cuenta ? 'La misma cuenta' : esc(pf.cuenta_acreditacion)}</dd></div>
                        <div><dt>Interés pactado</dt><dd>${plata(pf.interes, pf.moneda)} (${esc(pf.tna)}% TNA, ${dias(pf.dias)})</dd></div>
                        <div><dt>Cargado por</dt><dd>${esc(pf.creado_por)} · ${esc(pf.fecha_alta)}</dd></div>
                        ${pf.notas ? `<div class="inv-pf-datos-full"><dt>Notas</dt><dd>${esc(pf.notas)}</dd></div>` : ''}
                    </dl>
                    ${CFG.puedeEliminar ? `
                    <div class="inv-pf-acciones">
                        <button type="button" class="btn btn-outline-danger btn-sm" data-eliminar="${pf.pk}">Eliminar (lo cargué por error)</button>
                    </div>` : ''}
                </div>
            </article>`;
    }

    function vacioHtml() {
        const btn = CFG.puedeCrear
            ? '<button type="button" class="btn btn-primary btn-sm" data-nuevo>Nuevo plazo fijo</button>' : '';
        if (estadoFiltro === 'cobrados') {
            return '<div class="inv-vacio"><strong>Todavía no se cobró ningún plazo fijo.</strong>Cuando uno vence, el sistema acredita capital e intereses solo y aparece acá.</div>';
        }
        if (estadoFiltro === 'vigentes') {
            return `<div class="inv-vacio"><strong>No tenés plazos fijos vigentes.</strong>Cargá uno para ver cuánto vas a cobrar y cuándo.<br>${btn}</div>`;
        }
        return `<div class="inv-vacio"><strong>Todavía no cargaste ningún plazo fijo.</strong>${btn}</div>`;
    }

    function renderLista() {
        lista.innerHTML = plazos.length ? plazos.map(filaHtml).join('') : vacioHtml();
    }

    lista.addEventListener('click', (e) => {
        const nuevo = e.target.closest('[data-nuevo]');
        if (nuevo) { abrirModal(); return; }

        const elim = e.target.closest('[data-eliminar]');
        if (elim) { eliminar(parseInt(elim.dataset.eliminar, 10)); return; }

        const main = e.target.closest('.inv-pf-main');
        if (main) {
            const abierto = main.getAttribute('aria-expanded') === 'true';
            main.setAttribute('aria-expanded', String(!abierto));
            document.getElementById(main.getAttribute('aria-controls')).hidden = abierto;
        }
    });

    filtros.forEach((b) => b.addEventListener('click', () => {
        estadoFiltro = b.dataset.estado;
        filtros.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        cargar();
    }));

    // ── Eliminar (solo para corregir una carga equivocada) ─────────
    async function eliminar(pk) {
        const pf = plazos.find((p) => p.pk === pk);
        if (!pf) return;
        const mensaje = pf.estado === 'cobrado'
            ? `Se borra como si nunca se hubiera hecho: se anulan la salida de ${plata(pf.monto, pf.moneda)} de ${pf.cuenta_origen} y el cobro de ${plata(pf.monto_a_cobrar, pf.moneda)} en ${pf.cuenta_acreditacion}. Usalo solo si lo cargaste por error.`
            : `Se borra como si nunca se hubiera hecho: los ${plata(pf.monto, pf.moneda)} vuelven a figurar en ${pf.cuenta_origen}. Usalo solo si lo cargaste por error — un plazo fijo real no se puede cancelar antes de que venza.`;
        const ok = await KaiConfirm(mensaje, {
            title: `¿Eliminar el plazo fijo ${pf.numero}?`, danger: true, confirmText: 'Eliminar',
        });
        if (!ok) return;

        let data = {};
        let resp;
        try {
            resp = await fetch(CFG.urls.eliminar, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': getCookie('csrftoken') },
                body: JSON.stringify({ pk }),
            });
            data = await resp.json();
        } catch (e) { /* cae en el aviso de abajo */ }
        if (!resp || !resp.ok || data.error) {
            KaiToast.show(data.error || 'No se pudo eliminar el plazo fijo. Probá de nuevo.', 'danger');
            return;
        }
        // Devolver en el selector del modal lo que el borrado revirtió.
        ajustarSaldo(pf.cuenta_origen_pk, parseFloat(pf.monto));
        if (pf.estado === 'cobrado') ajustarSaldo(pf.cuenta_acreditacion_pk, -parseFloat(pf.monto_a_cobrar));
        KaiToast.show(`Plazo fijo ${pf.numero} eliminado.`, 'success');
        cargar();
    }

    // ══════════════════════════════════════════════════════════════
    //  MODAL — Nuevo plazo fijo
    // ══════════════════════════════════════════════════════════════
    const modalEl = document.getElementById('pfModal');
    const btnNuevo = document.getElementById('btnNuevoPlazoFijo');
    if (!CFG.puedeCrear || !modalEl) {
        cargar();
        return;
    }
    const modal = new bootstrap.Modal(modalEl);
    const $ = (id) => document.getElementById(id);
    const selCuenta = $('pfCuenta');
    const selAcred = $('pfAcreditacion');
    const inMonto = $('pfMonto');
    const inTna = $('pfTna');
    const inDias = $('pfDias');
    const inFecha = $('pfFecha');
    const inNotas = $('pfNotas');
    const chips = Array.from(document.querySelectorAll('#pfChips .inv-chip'));
    const saldoEl = $('pfSaldo');
    const saldoAviso = $('pfSaldoAviso');
    const errorEl = $('pfError');
    const preview = $('pfPreview');
    const btnConfirmar = $('btnConfirmarPlazoFijo');

    function cuentaPorPk(pk) { return CFG.cuentas.find((c) => String(c.pk) === String(pk)); }

    function llenarCuentas() {
        const hay = CFG.cuentas.length > 0;
        $('pfSinCuentas').hidden = hay;
        btnConfirmar.disabled = !hay;
        selCuenta.innerHTML = CFG.cuentas.map((c) =>
            `<option value="${c.pk}">${esc(c.etiqueta)}${c.moneda !== 'ARS' ? ` (${c.moneda})` : ''}</option>`
        ).join('');
        llenarAcreditacion();
    }

    function llenarAcreditacion() {
        const origen = cuentaPorPk(selCuenta.value);
        const otras = origen ? CFG.cuentas.filter((c) => c.pk !== origen.pk && c.moneda === origen.moneda) : [];
        selAcred.innerHTML = '<option value="">La misma cuenta</option>' +
            otras.map((c) => `<option value="${c.pk}">${esc(c.etiqueta)}</option>`).join('');
        selAcred.disabled = otras.length === 0;
    }

    function marcarChips() {
        chips.forEach((ch) => ch.setAttribute('aria-pressed', String(ch.dataset.dias === inDias.value)));
    }

    function datos() {
        return {
            cuenta: cuentaPorPk(selCuenta.value),
            acred: cuentaPorPk(selAcred.value),
            monto: parseFloat(inMonto.value),
            tna: parseFloat(inTna.value),
            dias: parseInt(inDias.value, 10),
            fecha: inFecha.value,
        };
    }

    function actualizar() {
        const d = datos();
        errorEl.hidden = true;

        // Saldo de la cuenta elegida y aviso si no alcanza.
        if (d.cuenta) {
            saldoEl.textContent = `Saldo actual: ${plata(d.cuenta.saldo, d.cuenta.moneda)}`;
            const saldo = parseFloat(d.cuenta.saldo);
            if (d.monto > 0 && d.monto > saldo) {
                saldoAviso.textContent = `${d.cuenta.etiqueta} tiene ${plata(d.cuenta.saldo, d.cuenta.moneda)}. Si confirmás, la cuenta queda en negativo en el sistema — revisá que esté todo cargado.`;
                saldoAviso.hidden = false;
            } else {
                saldoAviso.hidden = true;
            }
        } else {
            saldoEl.textContent = '';
            saldoAviso.hidden = true;
        }

        const completo = d.cuenta && d.monto > 0 && d.tna > 0 && d.dias >= 1 && d.fecha;
        if (!completo) { preview.hidden = true; return; }

        const interes = redondear2(d.monto * d.tna * d.dias / 36500);
        const cobro = redondear2(d.monto + interes);
        const vence = sumarDias(d.fecha, d.dias);
        const pctPeriodo = d.tna * d.dias / 365;
        const destino = d.acred ? d.acred.etiqueta : 'la misma cuenta';
        const mon = d.cuenta.moneda;

        $('pfPrevMonto').textContent = plata(d.monto, mon);
        $('pfPrevDesde').textContent = fecha(d.fecha);
        $('pfPrevCobro').textContent = plata(cobro, mon);
        $('pfPrevHasta').textContent = `el ${fecha(vence)}`;
        $('pfPrevGanancia').textContent =
            `Ganás ${plata(interes, mon)} en ${dias(d.dias)} (${KaiFormat.cantidad(pctPeriodo, 2)}% del monto).`;
        $('pfPrevRegla').textContent = vence <= CFG.hoy
            ? `Ya venció: se registra la salida el ${fecha(d.fecha)} y el cobro el ${fecha(vence)} en ${destino}.`
            : `Desde el ${fecha(d.fecha)} esa plata deja de estar disponible en ${d.cuenta.etiqueta}. Vuelve sola el ${fecha(vence)} a ${destino}, con los intereses. No se puede cancelar antes.`;
        preview.hidden = false;
    }

    function abrirModal() {
        llenarCuentas();
        inMonto.value = '';
        inTna.value = '';
        inDias.value = '30';
        inFecha.value = CFG.hoy;
        inNotas.value = '';
        marcarChips();
        actualizar();
        btnConfirmar.textContent = 'Confirmar plazo fijo';
        modal.show();
    }

    modalEl.addEventListener('shown.bs.modal', () => (CFG.cuentas.length ? inMonto : selCuenta).focus());
    if (btnNuevo) btnNuevo.addEventListener('click', abrirModal);
    selCuenta.addEventListener('change', () => { llenarAcreditacion(); actualizar(); });
    selAcred.addEventListener('change', actualizar);
    [inMonto, inTna, inFecha].forEach((el) => el.addEventListener('input', actualizar));
    inDias.addEventListener('input', () => { marcarChips(); actualizar(); });
    chips.forEach((ch) => ch.addEventListener('click', () => {
        inDias.value = ch.dataset.dias;
        marcarChips();
        actualizar();
    }));

    function mostrarError(msg) {
        errorEl.textContent = msg;
        errorEl.hidden = false;
        errorEl.scrollIntoView({ block: 'nearest' });
    }

    btnConfirmar.addEventListener('click', async () => {
        const d = datos();
        if (!d.cuenta) return mostrarError('Elegí la cuenta de donde sale la plata.');
        if (!(d.monto > 0)) return mostrarError('Ingresá el monto a invertir.');
        if (!(d.tna > 0)) return mostrarError('Ingresá la tasa nominal anual (TNA) que te da el banco.');
        if (!(d.dias >= 1)) return mostrarError('Elegí el plazo o escribí la cantidad de días.');
        if (!d.fecha) return mostrarError('Indicá la fecha en que hiciste el plazo fijo.');
        if (d.fecha > CFG.hoy) return mostrarError('La fecha no puede ser futura.');

        btnConfirmar.disabled = true;
        btnConfirmar.textContent = 'Confirmando…';
        let resp;
        let data = {};
        try {
            resp = await fetch(CFG.urls.crear, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': getCookie('csrftoken') },
                body: JSON.stringify({
                    cuenta_origen_pk: selCuenta.value,
                    cuenta_acreditacion_pk: selAcred.value || null,
                    monto: inMonto.value,
                    tna: inTna.value,
                    dias: d.dias,
                    fecha_constitucion: d.fecha,
                    notas: inNotas.value.trim(),
                }),
            });
            data = await resp.json();
        } catch (e) { /* cae en el aviso de abajo */ }
        btnConfirmar.disabled = false;
        btnConfirmar.textContent = 'Confirmar plazo fijo';

        if (!resp || !resp.ok || data.error) {
            mostrarError(data.error || 'No se pudo guardar el plazo fijo. Revisá la conexión y probá de nuevo.');
            return;
        }

        // Reflejar en el selector lo que ya se movió (sin recargar la página).
        ajustarSaldo(d.cuenta.pk, -d.monto);
        if (data.estado === 'cobrado') {
            ajustarSaldo((d.acred || d.cuenta).pk, parseFloat(data.monto_a_cobrar));
        }

        modal.hide();
        if (data.estado === 'cobrado') {
            KaiToast.show(`Plazo fijo ${data.numero} cargado. Como ya venció, se registró también el cobro de ${plata(data.monto_a_cobrar, d.cuenta.moneda)}.`, 'success', 7000);
        } else {
            KaiToast.show(`Plazo fijo ${data.numero} confirmado. Vuelven ${plata(data.monto_a_cobrar, d.cuenta.moneda)} el ${fecha(data.fecha_vencimiento)}.`, 'success', 7000);
        }
        const objetivo = data.estado === 'cobrado' ? 'cobrados' : 'vigentes';
        filtros.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.estado === objetivo)));
        estadoFiltro = objetivo;
        cargar();
    });

    cargar();
})();
