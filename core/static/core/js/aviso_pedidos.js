/* aviso_pedidos.js — el sonido de los pedidos del catálogo.

   Suena cuando entra un pedido y vuelve a sonar cada tanto mientras quede
   alguno sin atender: deja de sonar al tocar Vender o Cancelar. base.js le
   pasa, en cada consulta, cuántos esperan y cuál es el último.

   El timbre se genera acá mismo (Web Audio): no hay ningún archivo que bajar.
   Los navegadores no dejan sonar una página que nadie tocó todavía; si pasa
   eso, el aviso lo dice y arranca con el primer toque en cualquier lado. */
(function () {
    'use strict';

    const CADA_MS = 30000;
    const CLAVE_SILENCIO = 'kai_pedidos_silencio';   // por equipo: cada uno decide el suyo
    const CLAVE_ULTIMO = 'kai_pedidos_sono';         // {cuando, pedido}: compartido entre pestañas, para que suene una sola

    const aviso = document.getElementById('avisoPedidos');
    const botonSonido = document.getElementById('notifSonido');
    if (!aviso) return;

    let audio = null, espera = 0, porAtender = 0, ultimoPedido = 0, cerradoEn = 0;

    function leer(clave) {
        try { return JSON.parse(localStorage.getItem(clave)); } catch (e) { return null; }
    }
    function guardar(clave, valor) {
        try { localStorage.setItem(clave, JSON.stringify(valor)); } catch (e) { /* modo privado */ }
    }
    const silenciado = () => leer(CLAVE_SILENCIO) === true;
    const puedeSonar = () => !!audio && audio.state === 'running';

    function contexto() {
        const Clase = window.AudioContext || window.webkitAudioContext;
        if (!audio && Clase) {
            audio = new Clase();
            audio.onstatechange = pintar;
        }
        return audio;
    }

    /* Tres golpes de campana: cada nota lleva sus armónicos y se apaga sola. */
    function timbre() {
        const salida = audio.createDynamicsCompressor();
        salida.connect(audio.destination);
        [[0, 880], [0.2, 1174.7], [0.4, 1568]].forEach(function (nota) {
            [[1, 0.55], [2, 0.22], [3.01, 0.1]].forEach(function (armonico) {
                const inicio = audio.currentTime + 0.03 + nota[0];
                const onda = audio.createOscillator(), volumen = audio.createGain();
                onda.frequency.value = nota[1] * armonico[0];
                volumen.gain.setValueAtTime(0.0001, inicio);
                volumen.gain.exponentialRampToValueAtTime(armonico[1], inicio + 0.012);
                volumen.gain.exponentialRampToValueAtTime(0.0001, inicio + 1.3 / armonico[0]);
                onda.connect(volumen).connect(salida);
                onda.start(inicio);
                onda.stop(inicio + 1.4);
            });
        });
        aviso.classList.remove('aviso-pedidos--suena');
        void aviso.offsetWidth;
        aviso.classList.add('aviso-pedidos--suena');
    }

    function programar() {
        clearTimeout(espera);
        if (!porAtender || silenciado() || !contexto()) return;
        const previo = leer(CLAVE_ULTIMO) || { cuando: 0, pedido: 0 };
        const nuevo = ultimoPedido > previo.pedido;
        espera = setTimeout(sonar, nuevo ? 0 : Math.max(0, previo.cuando + CADA_MS - Date.now()));
    }

    // Dos pestañas abiertas cuentan los mismos 30 segundos y llegan juntas: la que toma el turno
    // suena y lo anota; la otra vuelve a mirar en un rato, cuando ya está anotado.
    function sonar() {
        if (!porAtender || silenciado()) return;
        if (!navigator.locks) return tocar();
        navigator.locks.request('kai_pedidos_timbre', { ifAvailable: true }, function (turno) {
            if (!turno) {
                clearTimeout(espera);
                espera = setTimeout(programar, 2000);
                return;
            }
            tocar();
            return new Promise(function (listo) { setTimeout(listo, 1500); });
        });
    }

    function tocar() {
        if (!porAtender || silenciado()) return;
        // Entre que se programó y ahora pudo sonar otra pestaña.
        const previo = leer(CLAVE_ULTIMO) || { cuando: 0, pedido: 0 };
        if (ultimoPedido <= previo.pedido && Date.now() - previo.cuando < CADA_MS - 500) return programar();
        if (!puedeSonar()) {
            audio.resume().catch(function () { /* hasta el primer toque */ });   // si el navegador lo permite, onstatechange avisa
            pintar();
            return;
        }
        timbre();
        guardar(CLAVE_ULTIMO, { cuando: Date.now(), pedido: Math.max(ultimoPedido, previo.pedido) });
        programar();
    }

    function pintar() {
        const callado = silenciado();
        aviso.hidden = !porAtender || cerradoEn >= ultimoPedido;
        aviso.querySelector('[data-aviso-texto]').textContent =
            porAtender === 1 ? 'Hay 1 pedido sin atender' : 'Hay ' + porAtender + ' pedidos sin atender';
        aviso.querySelector('[data-aviso-detalle]').textContent =
            callado ? 'El sonido está apagado en este equipo.'
                : puedeSonar() ? 'Suena cada ' + CADA_MS / 1000 + ' segundos hasta que lo vendas o lo canceles.'
                    : 'Tocá en cualquier lado para activar el sonido.';
        if (botonSonido) {
            botonSonido.setAttribute('aria-pressed', String(!callado));
            botonSonido.querySelector('span').textContent = callado ? 'Sonido apagado' : 'Sonido activado';
        }
    }

    function alTocar() {
        if (!contexto() || puedeSonar()) return;
        audio.resume().then(function () { pintar(); programar(); }, function () { /* sigue bloqueado */ });
    }
    ['pointerdown', 'keydown'].forEach(function (tipo) { document.addEventListener(tipo, alTocar, true); });

    if (botonSonido) botonSonido.addEventListener('click', function () {
        const activar = silenciado();
        if (activar) {
            // Al prenderlo se escucha una vez (prueba del volumen) y esa cuenta como la de ahora:
            // se anota antes de avisar a las otras pestañas, así ninguna suena encima.
            const previo = leer(CLAVE_ULTIMO) || { cuando: 0, pedido: 0 };
            guardar(CLAVE_ULTIMO, { cuando: Date.now(), pedido: Math.max(ultimoPedido, previo.pedido) });
        }
        guardar(CLAVE_SILENCIO, !activar);
        pintar();
        if (!activar) { clearTimeout(espera); return; }
        if (contexto()) audio.resume().then(function () { timbre(); programar(); });
    });
    aviso.querySelector('[data-aviso-cerrar]').addEventListener('click', function () {
        cerradoEn = ultimoPedido;     // se esconde el cartel; el sonido sigue y otro pedido lo vuelve a mostrar
        pintar();
    });
    // Se atendió, sonó o se silenció desde otra pestaña.
    window.addEventListener('storage', function (e) {
        if (e.key === CLAVE_SILENCIO || e.key === CLAVE_ULTIMO) { pintar(); programar(); }
    });

    window.KaiAvisoPedidos = {
        actualizar: function (datos) {
            porAtender = datos.por_atender || 0;
            ultimoPedido = datos.ultimo_pedido || 0;
            pintar();
            programar();
        },
    };
})();
