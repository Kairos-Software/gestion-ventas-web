from django.urls import path
from . import views, views_gastos, views_caja_diaria, views_transacciones, views_deudas, views_resumenes_tarjeta, views_cheques, views_cuentas_cobrar, views_cuenta_corriente, views_recargos, views_bienes, views_celulares, views_inversiones

app_name = 'caja'

urlpatterns = [

    # ══════════════════════════════════════════════════════════════════
    #  PÁGINAS
    # ══════════════════════════════════════════════════════════════════
    path('grande/',                  views.CajaGrandeView.as_view(),                  name='caja_grande'),
    path('diaria/',                  views_caja_diaria.CajaDiariaView.as_view(),      name='caja_diaria'),
    path('diaria/historial-turnos/', views_caja_diaria.HistorialTurnosView.as_view(), name='historial_turnos'),
    path('diaria/historial-diario/', views_caja_diaria.HistorialDiarioView.as_view(), name='historial_diario'),
    path('gastos/',                  views_gastos.GastosView.as_view(),               name='gastos'),
    path('transacciones/',           views_transacciones.TransaccionesPageView.as_view(), name='transacciones_listar_page'),
    path('deudas/',                  views_deudas.DeudasView.as_view(),               name='deudas'),
    path('cuentas-cobrar/',          views_cuentas_cobrar.CuentasCobrarView.as_view(), name='cuentas_cobrar'),
    path('cuenta-corriente/',        views_cuenta_corriente.CuentaCorrienteView.as_view(), name='cuenta_corriente'),
    path('cheques/',                 views_cheques.ChequesView.as_view(),             name='cheques'),
    path('recargos/',                views_recargos.RecargosView.as_view(),           name='recargos'),
    path('bienes/',                  views_bienes.BienesView.as_view(),               name='bienes'),
    path('inversiones/',             views_inversiones.InversionesView.as_view(),     name='inversiones'),
    path('celulares/',               views_celulares.CelularesView.as_view(),         name='celulares'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Caja grande
    # ══════════════════════════════════════════════════════════════════
    path('grande/balance/', views.BalanceGrandeAjax.as_view(), name='balance_grande'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Gastos
    # ══════════════════════════════════════════════════════════════════
    path('gastos/listar/',            views_gastos.ListarGastosAjax.as_view(),    name='listar_gastos'),
    path('gastos/crear/',             views_gastos.CrearGastoAjax.as_view(),      name='crear_gasto'),
    path('gastos/editar/<int:pk>/',   views_gastos.EditarGastoAjax.as_view(),     name='editar_gasto'),
    path('gastos/eliminar/<int:pk>/', views_gastos.EliminarGastoAjax.as_view(),   name='eliminar_gasto'),
    path('gastos/conceptos/sugerencias/', views_gastos.ConceptosSugerenciasAjax.as_view(), name='conceptos_sugerencias'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Movimientos programados (ingresos/egresos recurrentes)
    # ══════════════════════════════════════════════════════════════════
    path('gastos/programados/listar/',            views_gastos.ListarProgramadosAjax.as_view(),            name='listar_programados'),
    path('gastos/programados/crear/',             views_gastos.CrearProgramadoAjax.as_view(),              name='crear_programado'),
    path('gastos/programados/editar/<int:pk>/',   views_gastos.EditarProgramadoAjax.as_view(),             name='editar_programado'),
    path('gastos/programados/eliminar/<int:pk>/', views_gastos.EliminarProgramadoAjax.as_view(),           name='eliminar_programado'),
    path('gastos/programados/toggle/<int:pk>/',   views_gastos.ToggleActivoProgramadoAjax.as_view(),       name='toggle_programado'),
    path('gastos/programados/instancias/<int:pk>/confirmar/', views_gastos.ConfirmarInstanciaProgramadaAjax.as_view(), name='confirmar_instancia_programada'),
    path('gastos/programados/instancias/<int:pk>/anular/',    views_gastos.AnularInstanciaProgramadaAjax.as_view(),    name='anular_instancia_programada'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Deudas (créditos y préstamos)
    # ══════════════════════════════════════════════════════════════════
    path('deudas/listar/',                   views_deudas.ListarDeudasAjax.as_view(),    name='listar_deudas'),
    path('deudas/crear/',                    views_deudas.CrearDeudaAjax.as_view(),      name='crear_deuda'),
    path('deudas/editar/<int:pk>/',          views_deudas.EditarDeudaAjax.as_view(),     name='editar_deuda'),
    path('deudas/eliminar/<int:pk>/',        views_deudas.EliminarDeudaAjax.as_view(),   name='eliminar_deuda'),
    path('deudas/<int:pk>/',                 views_deudas.DetalleDeudaAjax.as_view(),    name='detalle_deuda'),
    path('deudas/cuotas/<int:pk>/confirmar/', views_deudas.ConfirmarCuotaAjax.as_view(), name='confirmar_cuota_deuda'),
    path('deudas/<int:pk>/abonar/',          views_deudas.RegistrarAbonoAjax.as_view(), name='registrar_abono_deuda'),
    path('deudas/<int:pk>/cuotas/',          views_deudas.EditarCuotasDeudaAjax.as_view(), name='editar_cuotas_deuda'),
    path('deudas/<int:pk>/convertir-variable/', views_deudas.ConvertirDeudaVariableAjax.as_view(), name='convertir_deuda_variable'),
    path('deudas/<int:pk>/cerrar-monto-desconocido/', views_deudas.CerrarMontoDesconocidoAjax.as_view(), name='cerrar_monto_desconocido_deuda'),
    path('deudas/cuota/<int:pk>/editar/',    views_deudas.EditarCuotaDeudaAjax.as_view(),   name='editar_cuota_deuda'),
    path('deudas/cuota/<int:pk>/eliminar/',  views_deudas.EliminarCuotaDeudaAjax.as_view(), name='eliminar_cuota_deuda'),
    path('deudas/cuota/<int:pk>/marcar-pagada/', views_deudas.MarcarCuotaPagadaAjax.as_view(), name='marcar_cuota_pagada'),
    path('deudas/cuota/<int:pk>/revertir-pendiente/', views_deudas.RevertirCuotaPagadaAjax.as_view(), name='revertir_cuota_pendiente'),
    path('deudas/previsualizar-cuotas/',     views_deudas.PrevisualizarCuotasAjax.as_view(),   name='previsualizar_cuotas_deuda'),
    path('deudas/documentos/subir/',         views_deudas.DeudaDocumentoSubirAjax.as_view(),   name='deuda_documento_subir'),
    path('deudas/documentos/eliminar/',      views_deudas.DeudaDocumentoEliminarAjax.as_view(), name='deuda_documento_eliminar'),

    # ══════════════════════════════════════════════════════════════════
    #  Resúmenes de tarjeta (agrupan cuotas de compra_credito)
    # ══════════════════════════════════════════════════════════════════
    path('deudas/resumenes-tarjeta/',            views_resumenes_tarjeta.ResumenesTarjetaView.as_view(),       name='resumenes_tarjeta'),
    path('deudas/resumenes/listar/',            views_resumenes_tarjeta.ListarResumenesTarjetaAjax.as_view(), name='listar_resumenes_tarjeta'),
    path('deudas/resumenes/<int:pk>/',          views_resumenes_tarjeta.DetalleResumenTarjetaAjax.as_view(),  name='detalle_resumen_tarjeta'),
    path('deudas/resumenes/<int:pk>/ajuste/',   views_resumenes_tarjeta.EditarAjusteResumenAjax.as_view(),    name='editar_ajuste_resumen_tarjeta'),
    path('deudas/resumenes/<int:pk>/pagar/',    views_resumenes_tarjeta.PagarResumenTarjetaAjax.as_view(),    name='pagar_resumen_tarjeta'),
    path('deudas/resumenes/<int:pk>/deshacer-pago/', views_resumenes_tarjeta.DeshacerPagoResumenAjax.as_view(), name='deshacer_pago_resumen_tarjeta'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Cuentas por cobrar (ventas en cuotas)
    # ══════════════════════════════════════════════════════════════════
    path('cuentas-cobrar/listar/',                   views_cuentas_cobrar.ListarCuentasCobrarAjax.as_view(),   name='listar_cuentas_cobrar'),
    path('cuentas-cobrar/crear/',                    views_cuentas_cobrar.CrearCuentaCobrarAjax.as_view(),     name='crear_cuenta_cobrar'),
    path('cuentas-cobrar/editar/<int:pk>/',          views_cuentas_cobrar.EditarCuentaCobrarAjax.as_view(),    name='editar_cuenta_cobrar'),
    path('cuentas-cobrar/eliminar/<int:pk>/',        views_cuentas_cobrar.EliminarCuentaCobrarAjax.as_view(),  name='eliminar_cuenta_cobrar'),
    path('cuentas-cobrar/<int:pk>/',                 views_cuentas_cobrar.DetalleCuentaCobrarAjax.as_view(),   name='detalle_cuenta_cobrar'),
    path('cuentas-cobrar/cuotas/<int:pk>/confirmar/', views_cuentas_cobrar.ConfirmarCuotaCobroAjax.as_view(),  name='confirmar_cuota_cobro'),
    path('cuentas-cobrar/<int:pk>/abonar/',          views_cuentas_cobrar.RegistrarAbonoCobroAjax.as_view(),  name='registrar_abono_cobro'),
    path('cuentas-cobrar/previsualizar-cuotas/',     views_cuentas_cobrar.PrevisualizarCuotasCobroAjax.as_view(),   name='previsualizar_cuotas_cobro'),
    path('cuentas-cobrar/documentos/subir/',         views_cuentas_cobrar.CuentaCobrarDocumentoSubirAjax.as_view(),   name='cuenta_cobrar_documento_subir'),
    path('cuentas-cobrar/documentos/eliminar/',      views_cuentas_cobrar.CuentaCobrarDocumentoEliminarAjax.as_view(), name='cuenta_cobrar_documento_eliminar'),
    path('cuentas-cobrar/pagare/subir/',              views_cuentas_cobrar.CuentaCobrarPagareSubirAjax.as_view(), name='cuenta_cobrar_pagare_subir'),
    path('cuentas-cobrar/cuotas/<int:pk>/comprobante/', views_cuentas_cobrar.EditarComprobanteCuotaAjax.as_view(), name='editar_comprobante_cuota'),
    path('cuentas-cobrar/buscar-cliente/',           views_cuentas_cobrar.BuscarClienteCobrarAjax.as_view(),  name='buscar_cliente_cobrar'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Cuenta corriente (saldo consolidado por cliente + cobro FIFO)
    # ══════════════════════════════════════════════════════════════════
    path('cuenta-corriente/listar/',                 views_cuenta_corriente.CuentaCorrienteListarAjax.as_view(),        name='cc_listar'),
    path('cuenta-corriente/cliente/<int:pk>/',       views_cuenta_corriente.CuentaCorrienteDetalleClienteAjax.as_view(), name='cc_detalle_cliente'),
    path('cuenta-corriente/cliente/<int:pk>/cobrar/', views_cuenta_corriente.CuentaCorrienteCobrarAjax.as_view(),        name='cc_cobrar'),
    path('cuenta-corriente/cobros/<int:pk>/anular/', views_cuenta_corriente.CuentaCorrienteAnularCobroAjax.as_view(),    name='cc_anular_cobro'),
    path('cuenta-corriente/deudas/<int:pk>/convertir-libre/', views_cuenta_corriente.CuentaCorrienteConvertirLibreAjax.as_view(), name='cc_convertir_libre'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Cheques
    # ══════════════════════════════════════════════════════════════════
    path('cheques/listar/',            views_cheques.ListarChequesAjax.as_view(),    name='listar_cheques'),
    path('cheques/crear/',             views_cheques.CrearChequeAjax.as_view(),      name='crear_cheque'),
    path('cheques/editar/<int:pk>/',   views_cheques.EditarChequeAjax.as_view(),     name='editar_cheque'),
    path('cheques/eliminar/<int:pk>/', views_cheques.EliminarChequeAjax.as_view(),   name='eliminar_cheque'),
    path('cheques/<int:pk>/confirmar/', views_cheques.ConfirmarChequeAjax.as_view(), name='confirmar_cheque'),
    path('cheques/<int:pk>/rechazar/',  views_cheques.RechazarChequeAjax.as_view(),  name='rechazar_cheque'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Recargos por medio de pago
    # ══════════════════════════════════════════════════════════════════
    path('recargos/guardar/',          views_recargos.RecargoGuardarAjax.as_view(),  name='recargo_guardar'),
    path('recargos/<int:pk>/baja/',    views_recargos.RecargoBajaAjax.as_view(),     name='recargo_baja'),
    path('recargos/<int:pk>/eliminar/', views_recargos.RecargoEliminarAjax.as_view(), name='recargo_eliminar'),
    path('recargos/tarjetas/guardar/', views_recargos.TarjetaGuardarAjax.as_view(),  name='tarjeta_guardar'),
    path('recargos/tarjetas/medios/',  views_recargos.TarjetaMediosGuardarAjax.as_view(), name='tarjeta_medios_guardar'),
    path('recargos/tarjetas/<int:pk>/baja/', views_recargos.TarjetaBajaAjax.as_view(), name='tarjeta_baja'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Bienes
    # ══════════════════════════════════════════════════════════════════
    path('bienes/listar/',   views_bienes.BienesListarAjax.as_view(),   name='bienes_listar'),
    path('bienes/acciones/', views_bienes.BienAccionesAjax.as_view(),   name='bien_acciones'),
    path('bienes/eliminar/', views_bienes.BienEliminarAjax.as_view(),   name='bien_eliminar'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Inversiones (plazos fijos)
    # ══════════════════════════════════════════════════════════════════
    path('inversiones/plazos-fijos/listar/',   views_inversiones.PlazosFijosListarAjax.as_view(), name='plazos_fijos_listar'),
    path('inversiones/plazos-fijos/crear/',    views_inversiones.PlazoFijoCrearAjax.as_view(),    name='plazo_fijo_crear'),
    path('inversiones/plazos-fijos/eliminar/', views_inversiones.PlazoFijoEliminarAjax.as_view(), name='plazo_fijo_eliminar'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Celulares + recargas
    # ══════════════════════════════════════════════════════════════════
    path('celulares/listar/',                        views_celulares.CelularesListarAjax.as_view(), name='celulares_listar'),
    path('celulares/acciones/',                       views_celulares.CelularAccionesAjax.as_view(), name='celular_acciones'),
    path('celulares/eliminar/',                       views_celulares.CelularEliminarAjax.as_view(), name='celular_eliminar'),
    path('celulares/<int:celular_pk>/recargas/',      views_celulares.RecargasListarAjax.as_view(),  name='recargas_listar'),
    path('celulares/<int:celular_pk>/recargas/acciones/', views_celulares.RecargaAccionesAjax.as_view(), name='recarga_acciones'),
    path('celulares/<int:celular_pk>/recargas/eliminar/', views_celulares.RecargaEliminarAjax.as_view(), name='recarga_eliminar'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Comunes
    # ══════════════════════════════════════════════════════════════════
    path('concepto/crear/', views.CrearConceptoAjax.as_view(), name='crear_concepto'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Caja diaria
    # ══════════════════════════════════════════════════════════════════
    path('diaria/abrir/',              views_caja_diaria.AbrirTurnoAjax.as_view(),          name='abrir_turno'),
    path('diaria/cerrar/',             views_caja_diaria.CerrarTurnoAjax.as_view(),         name='cerrar_turno'),
    path('diaria/turnos/<int:pk>/reabrir/', views_caja_diaria.ReabrirTurnoAjax.as_view(),   name='reabrir_turno'),
    path('diaria/estado/',             views_caja_diaria.EstadoCajaDiariaAjax.as_view(),    name='estado_caja_diaria'),
    path('diaria/historial-ajax/',     views_caja_diaria.HistorialTurnosAjax.as_view(),     name='historial_turnos_ajax'),
    path('diaria/eliminar-historial/', views_caja_diaria.EliminarHistorialAjax.as_view(),   name='eliminar_historial'),
    path('diaria/movimiento-manual/crear/',          views_caja_diaria.TurnoMovimientoManualCrearAjax.as_view(),    name='turno_mov_manual_crear'),
    path('diaria/movimiento-manual/<int:pk>/eliminar/', views_caja_diaria.TurnoMovimientoManualEliminarAjax.as_view(), name='turno_mov_manual_eliminar'),

    # ══════════════════════════════════════════════════════════════════
    #  AJAX — Transacciones
    # ══════════════════════════════════════════════════════════════════
    path('transacciones/calcular/',          views_transacciones.CalcularTransaccionAjax.as_view(), name='transacciones_calcular'),
    path('transacciones/crear/',             views_transacciones.CrearTransaccionAjax.as_view(),    name='transacciones_crear'),
    path('transacciones/listar/',            views_transacciones.ListarTransaccionesAjax.as_view(), name='transacciones_listar'),
    path('transacciones/<int:pk>/',          views_transacciones.DetalleTransaccionAjax.as_view(),  name='transacciones_detalle'),
    path('transacciones/<int:pk>/anular/',   views_transacciones.AnularTransaccionAjax.as_view(),   name='transacciones_anular'),
]