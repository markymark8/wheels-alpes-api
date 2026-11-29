/* ==========================================================================
   PÁGINA 100 — Perfil público del conductor  (RF4, muestra también la respuesta de RF7)
   --------------------------------------------------------------------------
   Página:  Security > Authentication = "Page Is Public"  (RF4: cualquiera, incluso sin cuenta)
   Items:
     P100_CONDUCTOR_ID  Select List. LOV SQL sobre Oracle:
         SELECT c.nombre || ' ' || c.apellidos AS d,
                c.documento_identidad          AS r
         FROM   conductor c
         ORDER  BY 1
       (Si se llega desde otra página, pasar P100_CONDUCTOR_ID por URL)
     P100_ORDEN         Select List, LOV estática:  Más recientes;fecha,Más útiles;utilidad
   Región "Reseñas" (Static Content), Source > HTML:
       <div id="resumen-conductor"></div>
       <div id="resenas-container"></div>
       <div class="wa-pag" id="paginacion"></div>
   Page > JavaScript > Function and Global Variable Declaration:  TODO ESTE ARCHIVO
   Page > JavaScript > Execute when Page Loads:                   iniciarP100();
   Dynamic Action: Change en P100_CONDUCTOR_ID, P100_ORDEN -> Execute JS:  pagina = 1; cargarResenas();
   ========================================================================== */

let pagina = 1;

function iniciarP100() {
  if (apex.item('P100_CONDUCTOR_ID').getValue()) cargarResenas();
}

async function cargarResenas() {
  const conductorId = apex.item('P100_CONDUCTOR_ID').getValue();
  if (!conductorId) return;
  const orden = apex.item('P100_ORDEN').getValue() || 'fecha';
  cargando('resenas-container');

  // Resumen precalculado (perfiles_reputacion): una sola lectura, como se definió en el diseño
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
