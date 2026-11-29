let pagina = 1;

function iniciarP100() {
  if (apex.item('P100_CONDUCTOR_ID').getValue()) cargarResenas();
}

async function cargarResenas() {
  const conductorId = apex.item('P100_CONDUCTOR_ID').getValue();
  if (!conductorId) return;
  const orden = apex.item('P100_ORDEN').getValue() || 'fecha';
  cargando('resenas-container');

  api('GET', `/conductores/${enc(conductorId)}/perfil`).then(p => {
    const dist = p.distribucion || {};
    document.getElementById('resumen-conductor').innerHTML = p.promedio_calificacion
      ? `<h3>${estrellas(p.promedio_calificacion)} ${p.promedio_calificacion}
           <span class="wa-muted">(${p.total_calificaciones} reseñas)</span></h3>
         <p class="wa-muted">${[5, 4, 3, 2, 1].map(n => `${n}★: ${dist[n] || 0}`).join(' · ')}</p>`
      : '<p class="wa-muted">Este conductor aún no tiene calificaciones.</p>';
  });

  const data = await api('GET', `/conductores/${enc(conductorId)}/resenas?orden=${orden}&pagina=${pagina}&tamano=5`);
  const cont = document.getElementById('resenas-container');
  if (data.total === 0) {
    cont.innerHTML = '<p>No hay reseñas publicadas.</p>';
    document.getElementById('paginacion').innerHTML = '';
    return;
  }

  cont.innerHTML = data.resenas.map(r => `
    <div class="wa-card">
      <div class="wa-head">
        <strong>${esc(r.pasajero_nombre)}</strong>
        ${estrellas(r.calificacion)}
        <span class="wa-muted">${fecha(r.fecha_creacion)}</span>
        ${r.estado === 'destacada' ? badgeEstado('destacada') : ''}
      </div>
      <p style="margin:6px 0">${esc(r.comentario)}</p>
      ${r.respuesta ? `<div class="wa-respuesta"><strong>Respuesta del conductor:</strong> ${esc(r.respuesta.texto)}
          <span class="wa-muted">${fecha(r.respuesta.fecha)}</span></div>` : ''}
      <div class="wa-acciones">
        <button type="button" class="t-Button t-Button--small" onclick="marcarUtil('${r.id}')">👍 Útil (${r.utilidad || 0})</button>
      </div>
    </div>`).join('');

  document.getElementById('paginacion').innerHTML = `
    <button type="button" class="t-Button t-Button--small" ${pagina <= 1 ? 'disabled' : ''} onclick="pagina--; cargarResenas()">« Anterior</button>
    <span>Página ${data.pagina} de ${data.paginas}</span>
    <button type="button" class="t-Button t-Button--small" ${pagina >= data.paginas ? 'disabled' : ''} onclick="pagina++; cargarResenas()">Siguiente »</button>`;
}

async function marcarUtil(id) {
  await api('POST', `/resenas/${id}/util`);
  cargarResenas();
}
