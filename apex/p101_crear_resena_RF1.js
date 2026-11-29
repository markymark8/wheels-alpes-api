/* ==========================================================================
   PÁGINA 101 — Crear reseña al conductor  (RF1)   [rol: pasajero]
   --------------------------------------------------------------------------
   Página: Security > Authorization Scheme = IS_PASAJERO   (ya existe en la app de la Entrega 2)
   Regla RF1 (según el diseño de la Parte 1):
     - "viaje COMPLETADO en el que ambos participaron": la LOV solo trae viajes con ESTADO = 'COMPLETADO'
        en los que el pasajero tiene una SOLICITUD con ESTADO = 'ACEPTADA' (una rechazada, pendiente o
        cancelada no cuenta como haber participado). El conductor sale de VIAJE.PLACA -> CARRO.DOCUMENTO_IDENTIDAD.
     - "no ha reseñado previamente ese viaje": el JS quita los ya reseñados y, además, el índice único
        (viaje_id, pasajero_id) de Mongo lo bloquea: la API responde 409.

   Items:
     P101_VIAJE_ID  Select List. LOV SQL (columnas verificadas contra esquema_original.sql y ajustes_modelo.sql):
         SELECT TO_CHAR(v.fecha_hora_salida, 'YYYY-MM-DD HH24:MI') || ' · ' || l.nombre
                || ' · ' || c.nombre || ' ' || c.apellidos  AS d,
                v.id_viaje                                  AS r
         FROM   viaje v
         JOIN   solicitud s ON s.id_viaje = v.id_viaje
         JOIN   carro     k ON k.placa = v.placa
         JOIN   conductor c ON c.documento_identidad = k.documento_identidad
         LEFT JOIN localidad l ON l.id_localidad = v.id_localidad
         WHERE  s.documento_identidad = :G_DOCUMENTO       -- pasajero logueado
         AND    s.estado = 'ACEPTADA'
         AND    v.estado = 'COMPLETADO'
         ORDER  BY v.fecha_hora_salida DESC
       Display Null Value: Sí  ("- Seleccione un viaje -")
     P101_CALIFICACION  Radio Group o Select List, LOV estática: 5;5,4;4,3;3,2;2,1;1
     P101_COMENTARIO    Textarea (Value Required)

   Ajax Callback (Page > Processing > Ajax Callback), nombre: DATOS_VIAJE
   Devuelve los datos que la reseña copia de Oracle (extended reference):
     ---------------------------------------------------------------------------
     DECLARE
       l_viaje NUMBER := TO_NUMBER(apex_application.g_x01);
     BEGIN
       FOR x IN (SELECT c.documento_identidad              AS conductor_id,
                        c.nombre || ' ' || c.apellidos     AS conductor_nombre,
                        c.universidad                      AS conductor_universidad,
                        v.id_localidad                     AS localidad_origen_id,
                        (SELECT p.nombre || ' ' || p.apellidos
                         FROM pasajero p WHERE p.documento_identidad = :G_DOCUMENTO) AS pasajero_nombre
                 FROM   viaje v
                 JOIN   carro k     ON k.placa = v.placa
                 JOIN   conductor c ON c.documento_identidad = k.documento_identidad
                 WHERE  v.id_viaje = l_viaje
                 AND    v.estado = 'COMPLETADO'
                 AND    EXISTS (SELECT 1 FROM solicitud s
                                WHERE s.id_viaje = v.id_viaje
                                AND   s.estado = 'ACEPTADA'
                                AND   s.documento_identidad = :G_DOCUMENTO)) LOOP
         apex_json.open_object;
         apex_json.write('conductor_id',          x.conductor_id);
         apex_json.write('conductor_nombre',      x.conductor_nombre);
         apex_json.write('conductor_universidad', x.conductor_universidad);
         apex_json.write('localidad_origen_id',   x.localidad_origen_id);
         apex_json.write('pasajero_nombre',       x.pasajero_nombre);
         apex_json.close_object;
       END LOOP;
     END;
     ---------------------------------------------------------------------------
     (El EXISTS vuelve a validar en el servidor la regla de RF1, por si alguien manipula el selector.)

   Botón PUBLICAR -> Action: Defined by Dynamic Action -> DA Click -> Execute JS:  publicarResena();
   Page > JavaScript > Function and Global Variable Declaration:  TODO ESTE ARCHIVO
   Page > JavaScript > Execute when Page Loads:                   iniciarP101();
   ========================================================================== */

const USUARIO_ID = '&G_DOCUMENTO.';   // DOCUMENTO_IDENTIDAD del pasajero logueado (texto)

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
