/* ==========================================================================
   PÁGINA 111 — Reseñas recibidas  (RF9 consultar, RF7 responder, RF8 eliminar, destacar)  [rol: conductor]
   --------------------------------------------------------------------------
   Página: Security > Authorization Scheme = IS_CONDUCTOR
   Items:
     P111_ORDEN      Select List estática: Fecha;fecha,Calificación;calificacion
     P111_DIRECCION  Select List estática: Descendente;desc,Ascendente;asc
   Región "Reseñas recibidas" (Static Content) HTML:   <div id="recibidas"></div>
   DA Change en P111_ORDEN, P111_DIRECCION -> Execute JS:  cargarRecibidas();
   Page > JavaScript > Function and Global Variable Declaration:  TODO ESTE ARCHIVO
   Page > JavaScript > Execute when Page Loads:                   cargarRecibidas();
   ========================================================================== */

const USUARIO_ID = '&G_DOCUMENTO.';

async function cargarRecibidas() {
  cargando('recibidas');
  const orden = apex.item('P111_ORDEN').getValue() || 'fecha';
  const dir = apex.item('P111_DIRECCION').getValue() || 'desc';
  const data = await api('GET', `/conductores/${enc(USUARIO_ID)}/resenas-recibidas?orden=${orden}&direccion=${dir}`);
  const cont = document.getElementById('recibidas');
  if (!data.length) { cont.innerHTML = '<p>No has recibido reseñas.</p>'; return; }

  cont.innerHTML = data.map(r => {
    const eliminada = r.estado === 'eliminada';
    const elim = r.eliminacion || {};
    return `
    <div class="wa-card">
      <div class="wa-head">
        <strong>${esc(r.pasajero_nombre)}</strong> ${estrellas(r.calificacion)} ${badgeEstado(r.estado)}
        <span class="wa-muted">Viaje ${r.viaje_id} · ${fecha(r.fecha_creacion)} · ${r.respondida ? '✔ Respondida' : 'Sin responder'}</span>
      </div>
      <p style="margin:6px 0">${esc(r.comentario)}</p>
      ${eliminada ? `<p class="wa-muted">Eliminada por el ${esc(elim.eliminada_por)} el
          ${elim.fecha ? new Date(elim.fecha).toLocaleString('es-CO') : ''}${elim.motivo ? ' — ' + esc(elim.motivo) : ''}</p>` : ''}
      ${r.respuesta ? `<div class="wa-respuesta"><strong>Tu respuesta:</strong> ${esc(r.respuesta.texto)}</div>` : ''}
      ${eliminada ? '' : `
      <div class="wa-acciones">
        <button type="button" class="t-Button t-Button--small" onclick="toggle('resp-${r.id}')">${r.respuesta ? 'Editar respuesta' : 'Responder'}</button>
        <button type="button" class="t-Button t-Button--small" onclick="destacar('${r.id}')">${r.estado === 'destacada' ? 'Quitar destacado' : '★ Destacar'}</button>
        <button type="button" class="t-Button t-Button--small t-Button--danger" onclick="toggle('elim-${r.id}')">Eliminar</button>
      </div>
      <div id="resp-${r.id}" style="display:none;margin-top:8px">
        <textarea class="wa-input" id="txt-${r.id}">${esc(r.respuesta?.texto || '')}</textarea>
        <button type="button" class="t-Button t-Button--hot t-Button--small" onclick="responder('${r.id}')">Publicar respuesta</button>
      </div>
      <div id="elim-${r.id}" style="display:none;margin-top:8px">
        <input class="text_field apex-item-text" style="width:100%" id="mot-${r.id}" placeholder="Motivo (política de convivencia que viola)">
        <button type="button" class="t-Button t-Button--danger t-Button--small" onclick="eliminar('${r.id}')">Confirmar eliminación</button>
      </div>`}
    </div>`;
  }).join('');
}

function toggle(id) {
  const el = document.getElementById(id);
  el.style.display = el.style.display === 'none' ? 'block' : 'none';
}

// RF7
async function responder(id) {
  const texto = document.getElementById('txt-' + id).value.trim();
  if (!texto) { mostrarError('La respuesta no puede estar vacía.'); return; }
  await api('PUT', `/resenas/${id}/respuesta`, { conductor_id: USUARIO_ID, texto });
  mostrarOk('Respuesta publicada');
  cargarRecibidas();
}

// RF8
async function eliminar(id) {
  const motivo = document.getElementById('mot-' + id).value.trim();
  await api('PUT', `/resenas/${id}/eliminar`, { conductor_id: USUARIO_ID, motivo: motivo || null });
  mostrarOk('Reseña eliminada');
  cargarRecibidas();
}

// Estado "destacada" (RF9)
async function destacar(id) {
  await api('PUT', `/resenas/${id}/destacar`, { conductor_id: USUARIO_ID });
  cargarRecibidas();
}
