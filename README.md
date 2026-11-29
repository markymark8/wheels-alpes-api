# Wheels Alpes: API de reseñas (MongoDB + FastAPI + Render + APEX)

Parte 5 de la Entrega 3 NoSQL. La arquitectura es la misma del Taller 3:

```
MongoDB Atlas (cluster0.quaqjwj / wheels_alpes)
        ▲  PyMongo
FastAPI (main.py) desplegada en Render
        ▲  fetch() desde el navegador
Páginas APEX (JS en "Execute when Page Loads" y en Dynamic Actions)
```

```
wheels-alpes-api/
├── main.py                 ← API completa (RF1–RF9, RFC1–RFC3, RFA1–RFA2)
├── requirements.txt        ← dependencias para Render
├── render.yaml             ← configuración de Render (opcional, también se puede hacer a mano)
├── .env.example            ← variables de entorno (copiar a .env; .env NO se sube)
├── scripts/seed_datos.py   ← datos de prueba
├── schemas/                ← copia de los $jsonSchema de la Parte 1 (Atlas)
├── tests/                  ← pruebas locales sin Mongo real (incluye validación contra los esquemas)
└── apex/                   ← código JS para pegar en cada página APEX
```

---

## Paso 0. Modelo de datos (verificado contra los `$jsonSchema` de la Parte 1)

Los validadores que hay en Atlas están copiados en `schemas/validadores_parte1.json`. Todos usan `additionalProperties: false`, así que **la API solo escribe campos definidos ahí**. La prueba `tests/test_api.py::test_documentos_cumplen_esquema_parte1` valida cada documento que escribe la API contra esos esquemas, y el script de datos de prueba también los cumple.

Los ids son los de Oracle: `viaje_id` = `VIAJE.ID_VIAJE` (número); `conductor_id` y `pasajero_id` = `DOCUMENTO_IDENTIDAD` (texto, máx. 15).

**`resenas`**

| Campo | Tipo / límite | Notas |
|---|---|---|
| `viaje_id`, `conductor_id`, `pasajero_id` | int / string | obligatorios |
| `pasajero_nombre` | string ≤ 100 | obligatorio (extended reference, RF4) |
| `conductor_universidad` | string ≤ 100 | opcional, `CONDUCTOR.UNIVERSIDAD` (RFC3) |
| `localidad_origen_id` | int | opcional, `VIAJE.ID_LOCALIDAD` (RFC1, promedio zonal RFC3) |
| `calificacion` | int 1–5 | obligatorio |
| `comentario` | string 1–1000 | obligatorio |
| `estado` | `publicada` \| `eliminada` \| `destacada` | obligatorio |
| `utilidad` | int ≥ 0 | obligatorio |
| `fecha_creacion` | date | obligatorio; `fecha_edicion` se agrega al editar (RF2) |
| `respuesta: {texto ≤ 500, fecha, fecha_edicion}` | embebido, opcional | RF7 |
| `eliminacion: {eliminada_por, fecha, motivo ≤ 300}` | embebido | obligatorio cuando `estado = eliminada` (RF3/RF8) |

> La reseña **no guarda el nombre del conductor**, porque el esquema no lo incluye. Las páginas APEX lo toman de la tabla `CONDUCTOR` de Oracle con el Application Process `NOMBRES_CONDUCTORES` (ver `apex/wheels-api.js`).

**`calificaciones_pasajero`**: `viaje_id`, `conductor_id`, `pasajero_id`, **`conductor_nombre` (obligatorio, ≤ 100)**, `puntuacion` (int 1–5), `comentario` (opcional, ≤ 200), `fecha_creacion`.

**`perfiles_reputacion`** (patrón Computed): `usuario_id`, `rol`, `promedio_calificacion` (0–5), `total_calificaciones`, `total_respuestas`, `total_eliminadas`, `distribucion {"1".."5"}`, `ultima_actualizacion`.
La API **lo recalcula después de cada escritura** que lo afecta (RF1, RF2, RF3, RF6, RF7, RF8). RF4 y el perfil del pasajero lo leen en una sola consulta. Si un usuario no tiene calificaciones se guarda `promedio_calificacion: 0` con `total_calificaciones: 0`, porque el esquema no acepta `null`.

Índices únicos que la API crea si no existen: `resenas (viaje_id, pasajero_id)`, `calificaciones_pasajero (viaje_id, conductor_id, pasajero_id)` y `perfiles_reputacion (usuario_id, rol)`.

### Pendiente (opcional) con el compañero de la Parte 1
- Si decide agregar `conductor_nombre` a `resenas`, se puede guardar ahí y dejar de consultarlo en Oracle. No es necesario: la app ya funciona sin ese campo.
- Si cambia algún esquema, hay que actualizar `schemas/validadores_parte1.json` y correr `pytest`. La prueba dice exactamente qué campo no cumple.

## Paso 1. Subir el código a GitHub

1. Copien esta carpeta dentro del repositorio del grupo, por ejemplo en `api/`. Si prefieren, usen un repo aparte; Render necesita leer el repo.
2. Verifiquen que **`.env` no se sube**. Ya está en `.gitignore`.
3. Hagan commit y push.

## Paso 2. Preparar MongoDB Atlas

En Atlas (proyecto del cluster `cluster0.quaqjwj`):

1. **Database Access → Add New Database User**: creen un usuario, por ejemplo `api_wheels`, con rol *Read and write to any database*. Guarden la contraseña.
2. **Network Access → Add IP Address → Allow access from anywhere (`0.0.0.0/0`)**. Es necesario porque Render (plan gratis) no tiene IP fija.
3. **Database → Connect → Drivers → Python**: copien la cadena, que se ve así:
   `mongodb+srv://api_wheels:<password>@cluster0.quaqjwj.mongodb.net/?retryWrites=true&w=majority`
   Reemplacen `<password>`. Si la contraseña tiene `@`, `/` o `:`, hay que codificarla, o mejor usen una sin símbolos.

## Paso 3. Probar la API en su computador

```bash
cd wheels-alpes-api
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
pytest -q                            # 4 passed (no toca Atlas)

cp .env.example .env                 # y pegue su MONGO_URI dentro
export $(cat .env | xargs)           # Windows PowerShell: $env:MONGO_URI="..."
uvicorn main:app --reload
```

Abran **http://localhost:8000/docs**. Ahí está Swagger, con todos los endpoints para probar con "Try it out". Prueben primero `GET /salud`: debe responder `{"mongo":"ok"}`.

## Paso 4. Desplegar en Render

1. En https://render.com → **New → Web Service** → conecten el repositorio de GitHub.
2. Configuración:
   - **Root Directory**: la carpeta donde está `main.py` (por ejemplo `api`), o vacío si está en la raíz.
   - **Runtime**: Python 3
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `uvicorn main:app --host 0.0.0.0 --port $PORT`
   - **Instance Type**: Free
3. **Environment Variables**:
   - `MONGO_URI` = la cadena del paso 2
   - `DB_NAME` = `wheels_alpes`
   - `PYTHON_VERSION` = `3.12.7`
4. **Create Web Service** y esperen el deploy (2–4 min).
5. Prueben en el navegador `https://SU-SERVICIO.onrender.com/salud` y `.../docs`.

> ⚠️ En el plan gratis, el servicio se duerme tras unos 15 min sin uso, y la primera petición tarda hasta un minuto. **Antes de una demo o de tomar capturas, abran `/salud` y esperen a que responda.**

## Paso 5. Cargar datos de prueba (para poder ver algo en APEX)

`scripts/seed_datos.py` reproduce la lógica de `poblacion.sql` de la Entrega 2. Usa los mismos 20 conductores (`9100000001`–`9100000020`), los 150 pasajeros (`9200000001`–`9200000150`), las 8 localidades y los viajes `1001`–`1120`. Solo crea reseñas y calificaciones para pares (viaje, pasajero) que en Oracle tienen **viaje COMPLETADO y solicitud ACEPTADA**, así que todo lo que hay en Mongo es coherente con Oracle. Deja más o menos un 20% de esos pares sin reseñar y un 25% sin calificar, para poder probar RF1 y RF6 en vivo.

```bash
python scripts/seed_datos.py --borrar
```

Al final, el script imprime un pasajero que tiene un viaje pendiente por reseñar, para usarlo en la demo de RF1. Las contraseñas son las de `contrasenas.sql` de la Entrega 2.

> Los viajes completados de Oracle van de agosto a octubre de 2026, así que RFC2 (evolución mensual) solo tendrá datos en esos meses del año 2026.

Si cargan datos por otro medio (Compass, script de la Parte 6), después llamen `POST /admin/recalcular-perfiles` desde `/docs` para que los perfiles queden al día. Coordinen con el compañero de la Parte 6: este script puede ser la base de su escenario 2.

## Paso 6. Configurar APEX (sobre la app de la Entrega 2)

Las páginas nuevas se agregan a la **misma app de la Entrega 2** (`WheelsAlpesTaller2`, export `f182057.sql`). Así se reutilizan el login, los roles y las tablas Oracle que ya existen.

### 6.1 Archivo JS común
1. **Shared Components → Static Application Files → Create File**: suban `apex/wheels-api.js`.
2. Editen la primera línea, `API_BASE`, con la URL de Render. Pueden hacerlo antes de subirlo o en el editor de APEX.
3. **Shared Components → User Interface Attributes → JavaScript → File URLs**: agreguen `#APP_FILES#wheels-api.js` **en una línea nueva**, sin borrar lo que ya hay ahí.
4. **Shared Components → Application Processes → Create**: `NOMBRES_CONDUCTORES`, Process Point **Ajax Callback**, sin Authorization. El código PL/SQL está en el comentario de `apex/wheels-api.js`. Devuelve los nombres de los conductores desde Oracle para las páginas 102, 120 y 122.

### 6.2 Usuario logueado y roles: ya existen, no hay que crear nada
La app de la Entrega 2 ya tiene lo necesario y las páginas nuevas lo usan tal cual:
- **`G_DOCUMENTO`** (application item): el DOCUMENTO_IDENTIDAD del usuario. Se llena en el proceso `ASIGNAR_ROL` de la página 1 (Home), buscando por `correo = :APP_USER` en `conductor` y luego en `pasajero`.
- **`G_ROL`**: `Conductor`, `Pasajero` o `Administrador`.
- **Authorization Schemes** `IS_CONDUCTOR`, `IS_PASAJERO` e `IS_ADMIN`: cada página nueva indica en su encabezado cuál usar.

### 6.3 Páginas
Cada archivo de `apex/` trae en el encabezado los items, regiones, botones y Dynamic Actions que hay que crear. El código se pega en **Page → JavaScript → Function and Global Variable Declaration**, y la llamada inicial va en **Execute when Page Loads**.

Las páginas se numeran **desde 100** porque la app ya usa 1, 4, 5, 6, 7, 21, 30, 40, 50, 60 y 9999.

| Página | Archivo | Requerimientos | Authorization |
|---|---|---|---|
| 100 Perfil del conductor | `p100_perfil_conductor_RF4.js` | RF4 (+ respuesta RF7) | **Página pública** |
| 101 Nueva reseña | `p101_crear_resena_RF1.js` | RF1 | IS_PASAJERO |
| 102 Mis reseñas | `p102_mis_resenas_RF2_RF3_RF5.js` | RF2, RF3, RF5 | IS_PASAJERO |
| 110 Calificar pasajero | `p110_calificar_pasajero_RF6.js` | RF6 | IS_CONDUCTOR |
| 111 Reseñas recibidas | `p111_resenas_recibidas_RF7_RF8_RF9.js` | RF7, RF8, RF9 | IS_CONDUCTOR |
| 120 Top conductores | `p120_122_consultas_...js` (bloque 120) | RFC1 | usuario autenticado |
| 121 Evolución conductor | `p120_122_consultas_...js` (bloque 121) | RFC2 | usuario autenticado |
| 122 Comparativo universidad | `p120_122_consultas_...js` (bloque 122) | RFC3 | usuario autenticado |
| 130 Reputación (conductor) | `p130_131_tableros_...js` (bloque 130) | RFA1 | IS_CONDUCTOR |
| 131 Reputación (pasajero) | `p130_131_tableros_...js` (bloque 131) | RFA2 | IS_PASAJERO |

Las LOV y el Ajax Callback `DATOS_VIAJE` ya usan las tablas y columnas reales de la Entrega 2 (`esquema_original.sql` + `ajustes_modelo.sql`):
- `VIAJE`: `ID_VIAJE`, `FECHA_HORA_SALIDA`, `ESTADO` ∈ {`PROGRAMADO`, `EN_CURSO`, `COMPLETADO`, `CANCELADO`}, `PLACA`, `ID_LOCALIDAD`
- `SOLICITUD`: `ID_VIAJE`, `DOCUMENTO_IDENTIDAD` (el pasajero), `ESTADO` ∈ {`PENDIENTE`, `ACEPTADA`, `RECHAZADA`, `CANCELADA`}
- `CARRO`: `PLACA`, `DOCUMENTO_IDENTIDAD` (el conductor)
- `CONDUCTOR` / `PASAJERO`: `DOCUMENTO_IDENTIDAD`, `NOMBRE`, `APELLIDOS`, `UNIVERSIDAD`
- `LOCALIDAD`: `ID_LOCALIDAD`, `NOMBRE`

Cómo se cumplen las reglas de RF1 y RF6:
- **"Viaje completado en el que ambos participaron"** = `VIAJE.ESTADO = 'COMPLETADO'` **y** `SOLICITUD.ESTADO = 'ACEPTADA'`. Una solicitud rechazada, pendiente o cancelada no cuenta. La LOV solo muestra esos viajes, y el Ajax Callback lo vuelve a validar en el servidor.
- **"No lo ha reseñado / calificado antes"**: el JS los quita del selector y, si aun así se intenta, el índice único de Mongo lo bloquea. La API responde 409 y APEX muestra el error.

**Navigation Menu** (Shared Components → Navigation Menu): agreguen una entrada por página, con el mismo Authorization Scheme de la tabla. Así lo hicieron en la Entrega 2 con *Inicio*, *Mi cuenta* y *Mis estadisticas*. Sugerencia de nombres:
- Conductor: *Reseñas recibidas* (111), *Calificar pasajeros* (110), *Mi reputación* (130)
- Pasajero: *Reseñar viaje* (101), *Mis reseñas* (102), *Mi reputación* (131)
- Todos: *Perfil de conductores* (100), *Top conductores* (120), *Evolución* (121), *Comparativo universidades* (122)

En la página 30 (*Viajes disponibles*) pueden agregar un enlace "Ver reseñas" por conductor que abra la página 100 con `P100_CONDUCTOR_ID`. Encaja muy bien con el caso de uso.

## Paso 7. Probar y tomar evidencias

Para cada RF/RFC/RFA, tomen una captura de la página APEX funcionando. Para RF2, RF3, RF7 y RF8 conviene también una captura del documento en Compass antes y después. Casos que vale la pena mostrar:
- RF1: reseñar el mismo viaje dos veces → mensaje "Ya reseñaste este viaje".
- RF2: intentar editar una reseña eliminada por el conductor → bloqueado.
- RF3/RF8: la reseña desaparece del perfil público (P10) y el promedio del perfil cambia, pero sigue en el historial (P12/P21) como "eliminada", con su objeto `eliminacion` (captura en Compass).
- RF4: cambiar orden y página, entrando **sin iniciar sesión** (página 100).
- RFC3: filas resaltadas por debajo del promedio zonal.

## Paso 8. Entrega

- **Export de APEX**: App Builder → la app → Export/Import → Export → `.sql`. Súbanlo al repo.
- El código de la API en el repo, y la URL de Render en el informe.
- Para el informe (arquitectura): el diagrama de arriba, más la tabla de páginas y endpoints de este README.
- La documentación va en la carpeta `docs/` del repo, como pide el enunciado.

---

## Endpoints

| Método | Ruta | Req. |
|---|---|---|
| POST | `/conductores/{conductor_id}/resenas` | RF1 |
| PUT | `/resenas/{id}` (body con `pasajero_id`) | RF2 |
| DELETE | `/resenas/{id}?pasajero_id=` | RF3 |
| GET | `/conductores/{id}/perfil` | RF4 (resumen de `perfiles_reputacion`) |
| GET | `/conductores/{id}/resenas?orden=fecha\|utilidad&pagina=&tamano=` | RF4 |
| POST | `/resenas/{id}/util` | RF4 (orden por utilidad) |
| GET | `/pasajeros/{id}/resenas` | RF5 |
| GET | `/pasajeros/{id}/viajes-resenados` | apoyo RF1 |
| POST | `/pasajeros/{pasajero_id}/calificaciones` | RF6 |
| GET | `/pasajeros/{id}/calificaciones` | RF6 (perfil público del pasajero) |
| GET | `/conductores/{id}/calificaciones-hechas` | apoyo RF6 |
| PUT | `/resenas/{id}/respuesta` | RF7 |
| PUT | `/resenas/{id}/eliminar` | RF8 |
| PUT | `/resenas/{id}/destacar` | RF9 (estado destacada) |
| GET | `/conductores/{id}/resenas-recibidas?orden=fecha\|calificacion&direccion=` | RF9 |
| GET | `/consultas/top-conductores?desde=&hasta=&localidad=` | RFC1 |
| GET | `/consultas/evolucion/{conductor_id}?anio=` | RFC2 |
| GET | `/consultas/universidad?universidad=` | RFC3 |
| GET | `/tableros/conductor/{id}?desde=&hasta=` | RFA1 |
| GET | `/tableros/pasajero/{id}?desde=&hasta=` | RFA2 |
| GET | `/catalogos` | localidades y universidades presentes en Mongo |
| POST | `/admin/recalcular-perfiles` | recalcula todos los perfiles |

Las fechas van en formato `YYYY-MM-DD`.

**Sobre RFC1, "viajes completados":** la API cuenta los viajes distintos con reseña en el período. Si piden todos los viajes completados (con o sin reseña), ese número sale de Oracle (`VIAJE`).

**Sobre RFC3, "promedio zonal":** como un conductor puede salir de varias localidades, se compara su promedio con el de las localidades donde opera, ponderado por sus reseñas. Conviene que la Parte 4 use la misma definición.

**Coordinación con la Parte 4:** los pipelines de RFC1–RFA2 están en `main.py`, en la sección "CONSULTAS" y "ANALÍTICA". Cuando su compañero tenga los pipelines definitivos, se reemplaza la lista `pipeline = [...]` de cada endpoint. Lo ideal es que la app ejecute exactamente las mismas sentencias que se documentan en el informe.

**Seguridad (alcance del curso):** la API confía en el `pasajero_id`/`conductor_id` (documento) que envía APEX, igual que el Taller 3, y sí verifica que la reseña pertenezca a ese usuario antes de editar, eliminar o responder. No hay autenticación entre APEX y la API.
