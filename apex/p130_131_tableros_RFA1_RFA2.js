

const USUARIO_ID = '&G_DOCUMENTO.';

function kpi(titulo, valor) {
  return `<div class="wa-kpi"><span class="wa-muted">${titulo}</span><b>${valor ?? '-'}</b></div>`;
}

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
