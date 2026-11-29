/* ==========================================================================
   PÁGINA 110 — Calificar pasajero  (RF6)   [rol: conductor]
   --------------------------------------------------------------------------
   Página: Security > Authorization Scheme = IS_CONDUCTOR   (ya existe en la app de la Entrega 2)
   Solo aparecen pasajeros con SOLICITUD ACEPTADA en viajes COMPLETADOS del conductor.
   Items:
     P110_VIAJE_PASAJERO  Select List. LOV SQL (columnas verificadas contra los scripts de la Entrega 2).
       El valor de retorno junta viaje y pasajero: "id_viaje:documento_pasajero"
         SELECT TO_CHAR(v.fecha_hora_salida, 'YYYY-MM-DD HH24:MI') || ' · ' || l.nombre
                || ' · ' || p.nombre || ' ' || p.apellidos   AS d,
                v.id_viaje || ':' || p.documento_identidad   AS r
         FROM   viaje v
         JOIN   carro     k ON k.placa = v.placa
         JOIN   solicitud s ON s.id_viaje = v.id_viaje
         JOIN   pasajero  p ON p.documento_identidad = s.documento_identidad
         LEFT JOIN localidad l ON l.id_localidad = v.id_localidad
         WHERE  k.documento_identidad = :G_DOCUMENTO        -- conductor logueado
         AND    s.estado = 'ACEPTADA'
         AND    v.estado = 'COMPLETADO'
         ORDER  BY v.fecha_hora_salida DESC
     P110_PUNTUACION  Radio Group / Select List: 5;5,4;4,3;3,2;2,1;1
     P110_COMENTARIO  Textarea (opcional, máx. 200 — límite del esquema)
     P110_CONDUCTOR_NOMBRE  Hidden. Source SQL Query (single value):
         SELECT nombre || ' ' || apellidos FROM conductor WHERE documento_identidad = :G_DOCUMENTO
   Región "Perfil del pasajero" (Static Content) HTML:  <div id="calif-pasajero"></div>
   Botón CALIFICAR -> DA Click -> Execute JS:            calificarPasajero();
   DA Change en P110_VIAJE_PASAJERO -> Execute JS:        verPerfilPasajero();
   Page > JavaScript > Function and Global Variable Declaration:  TODO ESTE ARCHIVO
   Page > JavaScript > Execute when Page Loads:                   iniciarP110();
   ========================================================================== */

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

// Perfil público del pasajero (RF6: "la calificación es visible en el perfil público del pasajero")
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
