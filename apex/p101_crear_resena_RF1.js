

const USUARIO_ID = '&G_DOCUMENTO.';

async function iniciarP101() {
  const yaResenados = await api('GET', `/pasajeros/${enc(USUARIO_ID)}/viajes-resenados`);
  const sel = document.getElementById('P101_VIAJE_ID');
  [...sel.options].forEach(o => { if (o.value && yaResenados.includes(parseInt(o.value))) o.remove(); });
  if (sel.options.length <= 1) mostrarOk('No tienes viajes completados pendientes por reseñar.');
}

async function publicarResena() {
  const viajeId = parseInt(apex.item('P101_VIAJE_ID').getValue());
  const calificacion = parseInt(apex.item('P101_CALIFICACION').getValue());
  const comentario = apex.item('P101_COMENTARIO').getValue().trim();
  if (!viajeId || !calificacion || !comentario) {
    mostrarError('Seleccione el viaje, la calificación y escriba un comentario.');
    return;
  }

  const info = await apex.server.process('DATOS_VIAJE', { x01: viajeId }, { dataType: 'json' });
  if (!info || !info.conductor_id) { mostrarError('El viaje no está completado o no participaste en él.'); return; }

  const body = {
    viaje_id: viajeId,
    pasajero_id: USUARIO_ID,
    pasajero_nombre: info.pasajero_nombre,
    conductor_universidad: info.conductor_universidad,
    calificacion: calificacion,
    comentario: comentario,
  };
  if (info.localidad_origen_id != null) body.localidad_origen_id = Number(info.localidad_origen_id);

  await api('POST', `/conductores/${enc(info.conductor_id)}/resenas`, body);

  mostrarOk('¡Reseña publicada!');
  apex.item('P101_COMENTARIO').setValue('');
  apex.item('P101_CALIFICACION').setValue('');
  iniciarP101();
}
