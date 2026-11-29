/* ==========================================================================
   PÁGINAS 130 y 131 — Tableros de reputación RFA1 (conductor) y RFA2 (pasajero)
   Cada sección es una página distinta: copie en cada página SOLO su bloque.
   En ambas: Function and Global Variable Declaration incluye la constante USUARIO_ID.
   ========================================================================== */

const USUARIO_ID = '&G_DOCUMENTO.';   // DOCUMENTO_IDENTIDAD (texto)

function kpi(titulo, valor) {
  return `<div class="wa-kpi"><span class="wa-muted">${titulo}</span><b>${valor ?? '-'}</b></div>`;
}


/* --------------------------------------------------------------------------
   PÁGINA 130 — RFA1: Tablero del conductor   [Authorization: IS_CONDUCTOR]
   Page > JavaScript > File URLs:   https://cdn.jsdelivr.net/npm/chart.js
   Items:  P130_DESDE, P130_HASTA (Date Picker, Format Mask YYYY-MM-DD)
   Región HTML:  <div id="kpis-conductor" class="wa-kpis"></div><canvas id="graf-conductor" height="100"></canvas>
   Botón FILTRAR -> DA Click -> Execute JS:  cargarTableroConductor();
   Execute when Page Loads:  cargarTableroConductor();
   -------------------------------------------------------------------------- */
let grafConductor;

async function cargarTableroConductor() {
  const p = new URLSearchParams();
  const desde = apex.item('P130_DESDE').getValue(), hasta = apex.item('P130_HASTA').getValue();
  if (desde) p.set('desde', desde);
  if (hasta) p.set('hasta', hasta);
  const t = await api('GET', `/tableros/conductor/${enc(USUARIO_ID)}?${p}`);
  document.getElementById('kpis-conductor').innerHTML =
    kpi('Calificación promedio', t.promedio_general ? `${t.promedio_general} ★` : '-') +
    kpi('Reseñas recibidas', t.total_resenas) +
    kpi('% respondidas', t.pct_respondidas + '%') +
    kpi('Reseñas eliminadas', t.eliminadas);
  if (grafConductor) grafConductor.destroy();
  grafConductor = new Chart(document.getElementById('graf-conductor'), {
    type: 'line',
    data: { labels: t.evolucion.map(e => e.periodo),
            datasets: [{ label: 'Calificación promedio mensual', data: t.evolucion.map(e => e.promedio),
                         tension: 0.3, borderColor: '#3b6fd8' }] },
    options: { scales: { y: { min: 1, max: 5 } } },
  });
}


/* --------------------------------------------------------------------------
   PÁGINA 131 — RFA2: Tablero del pasajero   [Authorization: IS_PASAJERO]
   Items:  P131_DESDE, P131_HASTA (Date Picker, Format Mask YYYY-MM-DD)
   Región HTML:  <div id="kpis-pasajero" class="wa-kpis"></div>
   Botón FILTRAR -> DA Click -> Execute JS:  cargarTableroPasajero();
   Execute when Page Loads:  cargarTableroPasajero();
   -------------------------------------------------------------------------- */
async function cargarTableroPasajero() {
  const p = new URLSearchParams();
  const desde = apex.item('P131_DESDE').getValue(), hasta = apex.item('P131_HASTA').getValue();
  if (desde) p.set('desde', desde);
  if (hasta) p.set('hasta', hasta);
  const t = await api('GET', `/tableros/pasajero/${enc(USUARIO_ID)}?${p}`);
  document.getElementById('kpis-pasajero').innerHTML =
    kpi('Reseñas escritas', t.total_resenas_escritas) +
    kpi('Calificación promedio otorgada', t.promedio_otorgado ? `${t.promedio_otorgado} ★` : '-') +
    kpi('Reseñas con respuesta', t.resenas_con_respuesta) +
    kpi('Calificación promedio recibida', t.promedio_recibido ? `${t.promedio_recibido} ★` : '-');
}
