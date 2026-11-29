/* ==========================================================================
   PÁGINAS 120, 121 y 122 — Consultas RFC1, RFC2, RFC3
   Cada sección es una página distinta: copie en cada página SOLO su bloque.
   El enunciado no restringe estas consultas a un rol: se dejan para cualquier usuario autenticado
   (Authorization: "Must Not Be Public User"). Si el grupo decide otra cosa, usar IS_ADMIN.
   ========================================================================== */


/* --------------------------------------------------------------------------
   PÁGINA 120 — RFC1: Top 10 conductores por calificación (filtro por localidad de origen)
   Items:
     P120_DESDE, P120_HASTA  Date Picker, Format Mask  YYYY-MM-DD
     P120_LOCALIDAD         Select List. LOV SQL (Oracle):
         SELECT nombre AS d, id_localidad AS r FROM localidad ORDER BY nombre
       Display Null Value: Sí ("- Todas las localidades -")
   Región HTML:  <div id="top-conductores"></div>
   Botón CONSULTAR -> DA Click -> Execute JS:  cargarTop();
   Execute when Page Loads:  cargarTop();
   -------------------------------------------------------------------------- */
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


/* --------------------------------------------------------------------------
   PÁGINA 121 — RFC2: Evolución mensual de un conductor
   Page > JavaScript > File URLs:   https://cdn.jsdelivr.net/npm/chart.js
   Items:
     P121_CONDUCTOR_ID  Select List con la misma LOV de conductores de la página 100
     P121_ANIO          Number Field. Default (PL/SQL Expression): TO_CHAR(SYSDATE,'YYYY')
   Región HTML:  <canvas id="grafico-evolucion" height="110"></canvas><div id="tabla-evolucion"></div>
   Botón CONSULTAR -> DA Click -> Execute JS:  cargarEvolucion();
   -------------------------------------------------------------------------- */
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


/* --------------------------------------------------------------------------
   PÁGINA 122 — RFC3: Comparativo de conductores por universidad
   Items:
     P122_UNIVERSIDAD  Select List. LOV SQL (Oracle):
         SELECT DISTINCT universidad AS d, universidad AS r FROM conductor ORDER BY 1
   Región HTML:  <div id="comparativo"></div>
   DA Change en P122_UNIVERSIDAD -> Execute JS:  cargarComparativo();
   -------------------------------------------------------------------------- */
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
