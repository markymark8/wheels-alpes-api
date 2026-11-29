/* ==========================================================================
   PÁGINA 102 — Mis reseñas  (RF5 consultar, RF2 editar, RF3 eliminar)   [rol: pasajero]
   --------------------------------------------------------------------------
   Página: Security > Authorization Scheme = IS_PASAJERO
   Región "Mis reseñas" (Static Content), Source > HTML:
       <div id="mis-resenas"></div>
   Page > JavaScript > Function and Global Variable Declaration:  TODO ESTE ARCHIVO
   Page > JavaScript > Execute when Page Loads:                   cargarMisResenas();
   (No necesita items: editar/eliminar se hace con botones dentro de cada tarjeta)
   ========================================================================== */

const USUARIO_ID = '&G_DOCUMENTO.';

async function cargarMisResenas() {
  cargando('mis-resenas');
  const [data, nombres] = await Promise.all([
    api('GET', `/pasajeros/${enc(USUARIO_ID)}/resenas`), nombresConductores()]);
  const cont = document.getElementById('mis-resenas');
  if (!data.length) { cont.innerHTML = '<p>Aún no has escrito reseñas.</p>'; return; }

  cont.innerHTML = data.map(r => {
    const eliminada = r.estado === 'eliminada';
    const elim = r.eliminacion || {};
    return `
    <div class="wa-card">
      <div class="wa-head">
        <strong>${esc(nombres[r.conductor_id] || 'Conductor ' + r.conductor_id)}</strong>
        ${estrellas(r.calificacion)} ${badgeEstado(r.estado)}
        <span class="wa-muted">Viaje ${r.viaje_id} · ${fecha(r.fecha_creacion)}
          ${r.fecha_edicion ? ' · editada ' + fecha(r.fecha_edicion) : ''}</span>
      </div>
      <p style="margin:6px 0">${esc(r.comentario)}</p>
      ${eliminada ? `<p class="wa-muted">Eliminada por el ${esc(elim.eliminada_por)} el ${fecha(elim.fecha)}</p>` : ''}
      <p class="wa-muted">${r.tiene_respuesta ? '✔ El conductor respondió' : 'Sin respuesta del conductor'}</p>
      ${r.respuesta ? `<div class="wa-respuesta">${esc(r.respuesta.texto)}</div>` : ''}
      ${eliminada ? '' : `
      <div class="wa-acciones">
        <button type="button" class="t-Button t-Button--small" onclick="mostrarEditor('${r.id}', ${r.calificacion})">Editar</button>
        <button type="button" class="t-Button t-Button--small t-Button--danger" onclick="eliminarResena('${r.id}')">Eliminar</button>
      </div>
      <div id="editor-${r.id}" style="display:none;margin-top:8px">
        <select id="cal-${r.id}">${[5, 4, 3, 2, 1].map(n => `<option value="${n}">${n} ★</option>`).join('')}</select>
        <textarea class="wa-input" id="txt-${r.id}">${esc(r.comentario)}</textarea>
        <button type="button" class="t-Button t-Button--hot t-Button--small" onclick="guardarEdicion('${r.id}')">Guardar</button>
      </div>`}
    </div>`;
  }).join('');
}

function mostrarEditor(id, cal) {
  document.getElementById('editor-' + id).style.display = 'block';
  document.getElementById('cal-' + id).value = cal;
}

// RF2
async function guardarEdicion(id) {
  const comentario = document.getElementById('txt-' + id).value.trim();
  if (!comentario) { mostrarError('El comentario no puede estar vacío.'); return; }
  await api('PUT', `/resenas/${id}`, {
    pasajero_id: USUARIO_ID,
    calificacion: parseInt(document.getElementById('cal-' + id).value),
    comentario: comentario,
  });
  mostrarOk('Reseña actualizada');
  cargarMisResenas();
}

// RF3
function eliminarResena(id) {
  apex.message.confirm('¿Eliminar esta reseña? Se retirará del perfil del conductor.', async ok => {
    if (!ok) return;
    await api('DELETE', `/resenas/${id}?pasajero_id=${enc(USUARIO_ID)}`);
    mostrarOk('Reseña eliminada');
    cargarMisResenas();
  });
}
