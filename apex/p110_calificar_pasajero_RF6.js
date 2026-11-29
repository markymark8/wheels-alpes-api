const USUARIO_ID = '&G_DOCUMENTO.';

async function iniciarP110() {
  const hechas = await api('GET', `/conductores/${enc(USUARIO_ID)}/calificaciones-hechas`);
  const claves = new Set(hechas.map(h => `${h.viaje_id}:${h.pasajero_id}`));
  const sel = document.getElementById('P110_VIAJE_PASAJERO');
  [...sel.options].forEach(o => { if (o.value && claves.has(o.value)) o.remove(); });
}

async function calificarPasajero() {
  const par = apex.item('P110_VIAJE_PASAJERO').getValue();
  const puntuacion = parseInt(apex.item('P110_PUNTUACION').getValue());
  if (!par || !puntuacion) { mostrarError('Seleccione el pasajero y la puntuación.'); return; }
  const [viaje, pasajeroId] = par.split(':');
  const comentario = apex.item('P110_COMENTARIO').getValue().trim();

  const body = { viaje_id: parseInt(viaje), conductor_id: USUARIO_ID, puntuacion };
  const nombre = apex.item('P110_CONDUCTOR_NOMBRE').getValue();
  if (!nombre) { mostrarError('No se encontró el nombre del conductor (revise el item P110_CONDUCTOR_NOMBRE).'); return; }
  body.conductor_nombre = nombre;                    // obligatorio en el esquema de calificaciones_pasajero
  if (comentario) body.comentario = comentario;      // opcional: solo se envía si se escribió

  await api('POST', `/pasajeros/${enc(pasajeroId)}/calificaciones`, body);
  mostrarOk('Pasajero calificado');
  apex.item('P110_COMENTARIO').setValue('');
  await verPerfilPasajero();
  iniciarP110();
}

// RF6: "la calificación es visible en el perfil público del pasajero
async function verPerfilPasajero() {
  const par = apex.item('P110_VIAJE_PASAJERO').getValue();
  const cont = document.getElementById('calif-pasajero');
  if (!par) { cont.innerHTML = ''; return; }
  const pasajeroId = par.split(':')[1];
  const d = await api('GET', `/pasajeros/${enc(pasajeroId)}/calificaciones?limite=5`);
  const p = d.perfil;
  cont.innerHTML = `<h4>${p.promedio_calificacion ? estrellas(p.promedio_calificacion) + ' ' + p.promedio_calificacion
      : 'Sin calificaciones'} <span class="wa-muted">(${p.total_calificaciones})</span></h4>` +
    d.calificaciones.map(c => `
      <div class="wa-card">${estrellas(c.puntuacion)} <span class="wa-muted">${fecha(c.fecha_creacion)}
        · ${esc(c.conductor_nombre || '')}</span>${c.comentario ? `<p>${esc(c.comentario)}</p>` : ''}</div>`).join('');
}
