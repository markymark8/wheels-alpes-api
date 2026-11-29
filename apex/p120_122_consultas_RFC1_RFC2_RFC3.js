async function cargarTop() {
  const p = new URLSearchParams();
  const desde = apex.item('P120_DESDE').getValue(), hasta = apex.item('P120_HASTA').getValue();
  const localidad = apex.item('P120_LOCALIDAD').getValue();
  if (desde) p.set('desde', desde);
  if (hasta) p.set('hasta', hasta);
  if (localidad) p.set('localidad', localidad);
  cargando('top-conductores');
  const [data, nombres] = await Promise.all([api('GET', `/consultas/top-conductores?${p}`), nombresConductores()]);
  document.getElementById('top-conductores').innerHTML = data.length ? `
    <table class="wa-tabla">
      <tr><th>#</th><th>Conductor</th><th>Calificación promedio</th><th>Reseñas</th><th>Viajes completados</th></tr>
      ${data.map((c, i) => `<tr><td>${i + 1}</td><td>${esc(nombres[c.conductor_id] || c.conductor_id)}</td>
        <td>${estrellas(c.promedio)} ${c.promedio}</td><td>${c.total_resenas}</td><td>${c.viajes_completados}</td></tr>`).join('')}
    </table>` : '<p>No hay datos para ese período.</p>';
}

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
let graficoEvolucion;

async function cargarEvolucion() {
  const id = apex.item('P121_CONDUCTOR_ID').getValue(), anio = apex.item('P121_ANIO').getValue();
  if (!id || !anio) { mostrarError('Seleccione conductor y año.'); return; }
  const data = await api('GET', `/consultas/evolucion/${enc(id)}?anio=${anio}`);
  if (graficoEvolucion) graficoEvolucion.destroy();
  graficoEvolucion = new Chart(document.getElementById('grafico-evolucion'), {
    type: 'line',
    data: { labels: MESES, datasets: [{ label: 'Calificación promedio', data: data.map(m => m.promedio),
            spanGaps: true, tension: 0.3, borderColor: '#3b6fd8' }] },
    options: { scales: { y: { min: 1, max: 5 } } },
  });
  // Tendencia: compara el primer y el último mes con datos
  const conDatos = data.filter(m => m.promedio !== null);
  let tendencia = 'Sin datos suficientes';
  if (conDatos.length >= 2) {
    const dif = conDatos[conDatos.length - 1].promedio - conDatos[0].promedio;
    tendencia = dif > 0.1 ? '📈 Tendencia positiva' : dif < -0.1 ? '📉 Tendencia negativa' : '➖ Estable';
  }
  document.getElementById('tabla-evolucion').innerHTML = `<h4>${tendencia}</h4>
    <table class="wa-tabla"><tr>${MESES.map(m => `<th>${m}</th>`).join('')}</tr>
    <tr>${data.map(m => `<td>${m.promedio ?? '-'}<br><span class="wa-muted">${m.total} reseñas</span></td>`).join('')}</tr></table>`;
}

async function cargarComparativo() {
  const uni = apex.item('P122_UNIVERSIDAD').getValue();
  if (!uni) return;
  cargando('comparativo');
  const [data, nombres] = await Promise.all([
    api('GET', `/consultas/universidad?universidad=${enc(uni)}`), nombresConductores()]);
  document.getElementById('comparativo').innerHTML = data.length ? `
    <p class="wa-muted">Promedio zonal = promedio de las localidades de origen donde opera el conductor.
       Las filas resaltadas están por debajo de ese promedio.</p>
    <table class="wa-tabla">
      <tr><th>Conductor</th><th>Promedio</th><th>Promedio zonal</th><th>Reseñas</th><th>% con respuesta</th><th>Localidades</th></tr>
      ${data.map(c => `<tr class="${c.bajo_promedio_zonal ? 'wa-bajo' : ''}">
        <td>${esc(nombres[c.conductor_id] || c.conductor_id)}${c.bajo_promedio_zonal ? ' ⚠' : ''}</td>
        <td>${c.promedio}</td><td>${c.promedio_zonal ?? '-'}</td><td>${c.total_resenas}</td>
        <td>${c.pct_respuesta}%</td><td>${c.localidades.join(', ')}</td></tr>`).join('')}
    </table>` : '<p>No hay conductores con reseñas en esa universidad.</p>';
}
