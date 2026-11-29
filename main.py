"""
Wheels Alpes - API de reseñas y calificaciones (MongoDB)
ISIS1511 - Entrega 3 NoSQL

Arquitectura (igual al Taller 3):  MongoDB Atlas  <--  FastAPI (Render)  <--  APEX (fetch desde el navegador)

Modelo de datos según el diseño de la Parte 1 (documento "Diseño de la base de datos - Partes 1a y 1b"):
  - resenas                 : reseña pasajero -> conductor. Embebe `respuesta` y `eliminacion` (opcionales).
                              Referencia viaje_id / conductor_id / pasajero_id (Oracle) y copia pasajero_nombre,
                              conductor_universidad y localidad_origen_id (extended reference).
                              El nombre del conductor NO se guarda aquí (no está en el esquema): APEX lo toma de Oracle.
  - calificaciones_pasajero : calificación conductor -> pasajero (campo `puntuacion`, conductor_nombre obligatorio).
  - perfiles_reputacion     : resumen precalculado por usuario y rol (patrón Computed). La API lo recalcula
                              después de cada escritura que lo afecta (RF1, RF2, RF3, RF6, RF7, RF8).

Todos los documentos cumplen los $jsonSchema de la Parte 1 (copia en schemas/validadores_parte1.json;
additionalProperties: false, así que la API solo escribe campos definidos ahí).

Identificadores compartidos con Oracle:
  viaje_id = VIAJE.ID_VIAJE (número) ; conductor_id / pasajero_id = DOCUMENTO_IDENTIDAD (texto)

Ejecutar local:    uvicorn main:app --reload
Docs interactivas: http://localhost:8000/docs
"""

import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Literal, Optional

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from pymongo import ASCENDING, DESCENDING, MongoClient, ReturnDocument
from pymongo.errors import DuplicateKeyError, OperationFailure

# ---------------------------------------------------------------------------
# Configuración
# ---------------------------------------------------------------------------
MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017")
DB_NAME = os.getenv("DB_NAME", "wheels_alpes")
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",")]

client = MongoClient(MONGO_URI)
db = client[DB_NAME]
resenas = db["resenas"]
calificaciones = db["calificaciones_pasajero"]
perfiles = db["perfiles_reputacion"]

PUBLICADA, ELIMINADA, DESTACADA = "publicada", "eliminada", "destacada"
VISIBLES = [PUBLICADA, DESTACADA]  # lo que cuenta en el perfil público


def crear_indices():
    """Índices de integridad definidos en 1b.v.
    Si la Parte 1 ya creó un índice con las mismas claves (aunque con otro nombre, p. ej.
    uq_resena_viaje_pasajero), MongoDB responde IndexOptionsConflict: se registra y se sigue,
    porque la regla ya está garantizada por el índice existente."""
    indices = [
        # RF1: un pasajero reseña una sola vez cada viaje
        (resenas, [("viaje_id", ASCENDING), ("pasajero_id", ASCENDING)], True),
        (resenas, [("conductor_id", ASCENDING), ("estado", ASCENDING), ("fecha_creacion", DESCENDING)], False),
        (resenas, [("pasajero_id", ASCENDING), ("fecha_creacion", DESCENDING)], False),
        # RF6: un conductor califica una sola vez a un pasajero por viaje
        (calificaciones, [("viaje_id", ASCENDING), ("conductor_id", ASCENDING), ("pasajero_id", ASCENDING)], True),
        (calificaciones, [("pasajero_id", ASCENDING), ("fecha_creacion", DESCENDING)], False),
        # Un perfil por usuario y rol
        (perfiles, [("usuario_id", ASCENDING), ("rol", ASCENDING)], True),
    ]
    for coleccion, claves, unico in indices:
        try:
            coleccion.create_index(claves, unique=unico)
        except OperationFailure as e:
            if e.code in (85, 86):  # ya existe un índice equivalente creado por la Parte 1
                print(f"[INFO] {coleccion.name}: ya existe un índice sobre {[k for k, _ in claves]} ({e.details.get('errmsg')})")
            else:
                print(f"[WARN] {coleccion.name}: no se pudo crear índice {claves}: {e}")


@asynccontextmanager
async def lifespan(_app):
    try:
        crear_indices()
    except Exception as e:  # sin conexión o sin permisos: la API arranca igual
        print(f"[WARN] No se pudieron revisar los índices: {e}")
    yield


app = FastAPI(title="Wheels Alpes - Reseñas API", version="2.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])


# ---------------------------------------------------------------------------
# Utilidades
# ---------------------------------------------------------------------------
def ahora():
    return datetime.now(timezone.utc)


def oid(id_str: str) -> ObjectId:
    try:
        return ObjectId(id_str)
    except (InvalidId, TypeError):
        raise HTTPException(400, "Id de reseña inválido")


def limpiar(doc):
    """Convierte ObjectId y fechas a texto para devolver JSON."""
    if isinstance(doc, list):
        return [limpiar(d) for d in doc]
    if isinstance(doc, dict):
        return {("id" if k == "_id" else k): limpiar(v) for k, v in doc.items()}
    if isinstance(doc, ObjectId):
        return str(doc)
    if isinstance(doc, datetime):
        return doc.isoformat()
    return doc


def parse_fecha(s: Optional[str], fin_de_dia=False) -> Optional[datetime]:
    if not s:
        return None
    try:
        d = datetime.fromisoformat(s)
    except ValueError:
        raise HTTPException(400, f"Fecha inválida: {s} (use YYYY-MM-DD)")
    if len(s) == 10 and fin_de_dia:
        d = d.replace(hour=23, minute=59, second=59)
    return d


def filtro_fechas(campo: str, desde: Optional[str], hasta: Optional[str]) -> dict:
    rango = {}
    if desde:
        rango["$gte"] = parse_fecha(desde)
    if hasta:
        rango["$lte"] = parse_fecha(hasta, fin_de_dia=True)
    return {campo: rango} if rango else {}


def get_resena(resena_id: str) -> dict:
    doc = resenas.find_one({"_id": oid(resena_id)})
    if not doc:
        raise HTTPException(404, "Reseña no encontrada")
    return doc


def r2(x):
    return round(x, 2) if x is not None else None


# ---------------------------------------------------------------------------
# perfiles_reputacion (patrón Computed)
# Se recalcula desde los documentos fuente en vez de sumar/restar: así nunca queda
# desalineado aunque una operación falle a mitad de camino. Cuesta poco porque usa
# el índice por conductor_id / pasajero_id.
# ---------------------------------------------------------------------------
def _distribucion(coleccion, match, campo):
    dist = {str(i): 0 for i in range(1, 6)}
    for d in coleccion.aggregate([{"$match": match}, {"$group": {"_id": f"${campo}", "n": {"$sum": 1}}}]):
        if d["_id"] is not None:
            dist[str(d["_id"])] = d["n"]
    return dist


def recalcular_perfil_conductor(conductor_id: str) -> dict:
    agg = list(resenas.aggregate([
        {"$match": {"conductor_id": conductor_id}},
        {"$group": {
            "_id": None,
            "suma": {"$sum": {"$cond": [{"$in": ["$estado", VISIBLES]}, "$calificacion", 0]}},
            "visibles": {"$sum": {"$cond": [{"$in": ["$estado", VISIBLES]}, 1, 0]}},
            "respuestas": {"$sum": {"$cond": [{"$and": [{"$in": ["$estado", VISIBLES]},
                                                        {"$ifNull": ["$respuesta", False]}]}, 1, 0]}},
            "eliminadas": {"$sum": {"$cond": [{"$eq": ["$estado", ELIMINADA]}, 1, 0]}},
        }},
    ]))
    a = agg[0] if agg else {"suma": 0, "visibles": 0, "respuestas": 0, "eliminadas": 0}
    perfil = {
        "usuario_id": conductor_id,
        "rol": "conductor",
        # el esquema exige un número 0-5: sin reseñas se guarda 0 (total_calificaciones = 0 lo distingue)
        "promedio_calificacion": r2(a["suma"] / a["visibles"]) if a["visibles"] else 0.0,
        "total_calificaciones": a["visibles"],
        "total_respuestas": a["respuestas"],
        "total_eliminadas": a["eliminadas"],
        "distribucion": _distribucion(resenas, {"conductor_id": conductor_id, "estado": {"$in": VISIBLES}},
                                      "calificacion"),
        "ultima_actualizacion": ahora(),
    }
    perfiles.update_one({"usuario_id": conductor_id, "rol": "conductor"}, {"$set": perfil}, upsert=True)
    return perfil


def recalcular_perfil_pasajero(pasajero_id: str) -> dict:
    agg = list(calificaciones.aggregate([
        {"$match": {"pasajero_id": pasajero_id}},
        {"$group": {"_id": None, "prom": {"$avg": "$puntuacion"}, "n": {"$sum": 1}}},
    ]))
    a = agg[0] if agg else {"prom": None, "n": 0}
    perfil = {
        "usuario_id": pasajero_id,
        "rol": "pasajero",
        "promedio_calificacion": r2(a["prom"]) if a["prom"] is not None else 0.0,
        "total_calificaciones": a["n"],
        "distribucion": _distribucion(calificaciones, {"pasajero_id": pasajero_id}, "puntuacion"),
        "ultima_actualizacion": ahora(),
    }
    perfiles.update_one({"usuario_id": pasajero_id, "rol": "pasajero"}, {"$set": perfil}, upsert=True)
    return perfil


def recalcular_todos_los_perfiles() -> dict:
    conductores = resenas.distinct("conductor_id")
    pasajeros = calificaciones.distinct("pasajero_id")
    for c in conductores:
        recalcular_perfil_conductor(c)
    for p in pasajeros:
        recalcular_perfil_pasajero(p)
    return {"conductores": len(conductores), "pasajeros": len(pasajeros)}


def leer_perfil(usuario_id: str, rol: str) -> dict:
    p = perfiles.find_one({"usuario_id": usuario_id, "rol": rol}, {"_id": 0})
    if not p:  # aún no existe (usuario sin reseñas): se calcula en el momento
        p = recalcular_perfil_conductor(usuario_id) if rol == "conductor" else recalcular_perfil_pasajero(usuario_id)
    return limpiar(p)


# ---------------------------------------------------------------------------
# Modelos de entrada
# ---------------------------------------------------------------------------
# Límites iguales a los del $jsonSchema: el error sale claro en la API (422) y no como "Document failed validation"
class ResenaIn(BaseModel):
    viaje_id: int = Field(ge=1)
    pasajero_id: str = Field(min_length=1, max_length=15)
    pasajero_nombre: str = Field(min_length=1, max_length=100)
    conductor_universidad: Optional[str] = Field(default=None, min_length=1, max_length=100)  # CONDUCTOR.UNIVERSIDAD
    localidad_origen_id: Optional[int] = None       # VIAJE.ID_LOCALIDAD (RFC1, promedio zonal RFC3)
    calificacion: int = Field(ge=1, le=5)
    comentario: str = Field(min_length=1, max_length=1000)


class ResenaEdit(BaseModel):
    pasajero_id: str
    calificacion: int = Field(ge=1, le=5)
    comentario: str = Field(min_length=1, max_length=1000)


class AccionConductor(BaseModel):
    conductor_id: str


class EliminarConductor(BaseModel):
    conductor_id: str
    motivo: Optional[str] = Field(default=None, max_length=300)


class RespuestaIn(BaseModel):
    conductor_id: str
    texto: str = Field(min_length=1, max_length=500)


class CalificacionIn(BaseModel):
    viaje_id: int = Field(ge=1)
    conductor_id: str = Field(min_length=1, max_length=15)
    conductor_nombre: str = Field(min_length=1, max_length=100)   # obligatorio en el esquema
    puntuacion: int = Field(ge=1, le=5)
    comentario: Optional[str] = Field(default=None, max_length=200)


# ---------------------------------------------------------------------------
# Salud / administración
# ---------------------------------------------------------------------------
@app.api_route("/", methods=["GET", "HEAD"])  # Render revisa el servicio con HEAD /
def raiz():
    return {"ok": True, "servicio": "Wheels Alpes - Reseñas", "docs": "/docs"}


@app.get("/salud")
def salud():
    client.admin.command("ping")
    return {"mongo": "ok", "db": DB_NAME}


@app.post("/admin/recalcular-perfiles")
def admin_recalcular():
    """Útil después de cargar datos de prueba directamente en Mongo."""
    return recalcular_todos_los_perfiles()


# ===========================================================================
# PASAJERO
# ===========================================================================

# RF1 - Crear reseña. "Viaje completado en el que ambos participaron" se valida en APEX/Oracle
# (VIAJE + SOLICITUD); "no reseñado antes" lo garantiza el índice único (viaje_id, pasajero_id).
@app.post("/conductores/{conductor_id}/resenas", status_code=201)
def crear_resena(conductor_id: str, r: ResenaIn):
    doc = r.model_dump(exclude_none=True)
    doc.update({"conductor_id": conductor_id, "estado": PUBLICADA, "utilidad": 0, "fecha_creacion": ahora()})
    try:
        res = resenas.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(409, "Ya reseñaste este viaje")
    doc["_id"] = res.inserted_id
    recalcular_perfil_conductor(conductor_id)
    return limpiar(doc)


# RF2 - Editar reseña (mientras no haya sido eliminada)
@app.put("/resenas/{resena_id}")
def editar_resena(resena_id: str, e: ResenaEdit):
    doc = get_resena(resena_id)
    if doc["pasajero_id"] != e.pasajero_id:
        raise HTTPException(403, "Solo el autor puede editar la reseña")
    if doc.get("estado") == ELIMINADA:
        raise HTTPException(409, "La reseña fue eliminada y ya no se puede editar")
    nuevo = resenas.find_one_and_update(
        {"_id": doc["_id"]},
        {"$set": {"calificacion": e.calificacion, "comentario": e.comentario, "fecha_edicion": ahora()}},
        return_document=ReturnDocument.AFTER,
    )
    recalcular_perfil_conductor(doc["conductor_id"])
    return limpiar(nuevo)


# RF3 - Eliminar reseña (pasajero). Borrado lógico con `eliminacion` embebida.
@app.delete("/resenas/{resena_id}")
def eliminar_resena_pasajero(resena_id: str, pasajero_id: str = Query(...)):
    doc = get_resena(resena_id)
    if doc["pasajero_id"] != pasajero_id:
        raise HTTPException(403, "Solo el autor puede eliminar la reseña")
    if doc.get("estado") == ELIMINADA:
        raise HTTPException(409, "La reseña ya estaba eliminada")
    nuevo = resenas.find_one_and_update(
        {"_id": doc["_id"]},
        {"$set": {"estado": ELIMINADA, "eliminacion": {"eliminada_por": "pasajero", "fecha": ahora()}}},
        return_document=ReturnDocument.AFTER,
    )
    recalcular_perfil_conductor(doc["conductor_id"])
    return limpiar(nuevo)


# Perfil público del conductor (lee el resumen precalculado: una sola consulta)
@app.get("/conductores/{conductor_id}/perfil")
def perfil_conductor(conductor_id: str):
    return leer_perfil(conductor_id, "conductor")


# RF4 - Reseñas publicadas de un conductor, ordenadas y paginadas
@app.get("/conductores/{conductor_id}/resenas")
def resenas_publicas(
    conductor_id: str,
    orden: Literal["fecha", "utilidad"] = "fecha",
    pagina: int = Query(1, ge=1),
    tamano: int = Query(5, ge=1, le=50),
):
    filtro = {"conductor_id": conductor_id, "estado": {"$in": VISIBLES}}
    sort = ([("fecha_creacion", DESCENDING)] if orden == "fecha"
            else [("utilidad", DESCENDING), ("fecha_creacion", DESCENDING)])
    total = resenas.count_documents(filtro)
    proyeccion = {"fecha_creacion": 1, "calificacion": 1, "comentario": 1, "pasajero_nombre": 1,
                  "utilidad": 1, "respuesta": 1, "estado": 1, "fecha_edicion": 1}
    docs = list(resenas.find(filtro, proyeccion).sort(sort).skip((pagina - 1) * tamano).limit(tamano))
    return {"total": total, "pagina": pagina, "tamano": tamano,
            "paginas": (total + tamano - 1) // tamano, "resenas": limpiar(docs)}


# Votar "útil" (alimenta el orden por utilidad de RF4)
@app.post("/resenas/{resena_id}/util")
def marcar_util(resena_id: str):
    nuevo = resenas.find_one_and_update(
        {"_id": oid(resena_id), "estado": {"$in": VISIBLES}}, {"$inc": {"utilidad": 1}},
        return_document=ReturnDocument.AFTER,
    )
    if not nuevo:
        raise HTTPException(404, "Reseña no encontrada")
    return {"id": resena_id, "utilidad": nuevo["utilidad"]}


# RF5 - Historial de reseñas escritas por el pasajero
@app.get("/pasajeros/{pasajero_id}/resenas")
def historial_pasajero(pasajero_id: str):
    docs = list(resenas.find({"pasajero_id": pasajero_id}).sort("fecha_creacion", DESCENDING))
    for d in docs:
        d["tiene_respuesta"] = bool(d.get("respuesta"))
    return limpiar(docs)


# Viajes ya reseñados por el pasajero (para quitarlos del selector en APEX)
@app.get("/pasajeros/{pasajero_id}/viajes-resenados")
def viajes_resenados(pasajero_id: str):
    return resenas.distinct("viaje_id", {"pasajero_id": pasajero_id})


# Perfil público del pasajero (RF6: "la calificación es visible en el perfil público del pasajero")
@app.get("/pasajeros/{pasajero_id}/calificaciones")
def calificaciones_pasajero(pasajero_id: str, limite: int = Query(10, ge=1, le=100)):
    docs = list(calificaciones.find({"pasajero_id": pasajero_id}).sort("fecha_creacion", DESCENDING).limit(limite))
    return {"perfil": leer_perfil(pasajero_id, "pasajero"), "calificaciones": limpiar(docs)}


# ===========================================================================
# CONDUCTOR
# ===========================================================================

# RF6 - Calificar pasajero
@app.post("/pasajeros/{pasajero_id}/calificaciones", status_code=201)
def calificar_pasajero(pasajero_id: str, c: CalificacionIn):
    doc = c.model_dump(exclude_none=True)
    if not (doc.get("comentario") or "").strip():
        doc.pop("comentario", None)  # comentario opcional: no se guarda vacío
    doc.update({"pasajero_id": pasajero_id, "fecha_creacion": ahora()})
    try:
        res = calificaciones.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(409, "Ya calificaste a este pasajero en ese viaje")
    doc["_id"] = res.inserted_id
    recalcular_perfil_pasajero(pasajero_id)
    return limpiar(doc)


# Pares (viaje, pasajero) ya calificados por el conductor (para filtrar el selector en APEX)
@app.get("/conductores/{conductor_id}/calificaciones-hechas")
def calificaciones_hechas(conductor_id: str):
    return list(calificaciones.find({"conductor_id": conductor_id}, {"_id": 0, "viaje_id": 1, "pasajero_id": 1}))


# RF7 - Agregar o editar respuesta pública (embebida)
@app.put("/resenas/{resena_id}/respuesta")
def responder(resena_id: str, r: RespuestaIn):
    doc = get_resena(resena_id)
    if doc["conductor_id"] != r.conductor_id:
        raise HTTPException(403, "Solo el conductor reseñado puede responder")
    if doc.get("estado") == ELIMINADA:
        raise HTTPException(409, "No se puede responder una reseña eliminada")
    previa = doc.get("respuesta") or {}
    respuesta = {"texto": r.texto, "fecha": previa.get("fecha", ahora())}
    if previa:
        respuesta["fecha_edicion"] = ahora()
    nuevo = resenas.find_one_and_update({"_id": doc["_id"]}, {"$set": {"respuesta": respuesta}},
                                        return_document=ReturnDocument.AFTER)
    recalcular_perfil_conductor(doc["conductor_id"])
    return limpiar(nuevo)


# RF8 - Eliminar reseña por violar políticas (eliminacion embebida con marca de tiempo)
@app.put("/resenas/{resena_id}/eliminar")
def eliminar_resena_conductor(resena_id: str, e: EliminarConductor):
    doc = get_resena(resena_id)
    if doc["conductor_id"] != e.conductor_id:
        raise HTTPException(403, "Solo el conductor reseñado puede eliminarla")
    if doc.get("estado") == ELIMINADA:
        raise HTTPException(409, "La reseña ya estaba eliminada")
    eliminacion = {"eliminada_por": "conductor", "fecha": ahora()}
    if e.motivo:
        eliminacion["motivo"] = e.motivo
    nuevo = resenas.find_one_and_update({"_id": doc["_id"]},
                                        {"$set": {"estado": ELIMINADA, "eliminacion": eliminacion}},
                                        return_document=ReturnDocument.AFTER)
    recalcular_perfil_conductor(doc["conductor_id"])
    return limpiar(nuevo)


# Destacar / quitar destacado (estado "destacada" de RF9)
@app.put("/resenas/{resena_id}/destacar")
def destacar(resena_id: str, a: AccionConductor):
    doc = get_resena(resena_id)
    if doc["conductor_id"] != a.conductor_id:
        raise HTTPException(403, "Solo el conductor reseñado puede destacarla")
    if doc.get("estado") == ELIMINADA:
        raise HTTPException(409, "No se puede destacar una reseña eliminada")
    nuevo_estado = PUBLICADA if doc.get("estado") == DESTACADA else DESTACADA
    nuevo = resenas.find_one_and_update({"_id": doc["_id"]}, {"$set": {"estado": nuevo_estado}},
                                        return_document=ReturnDocument.AFTER)
    return limpiar(nuevo)


# RF9 - Reseñas recibidas por el conductor (todas, con estado)
@app.get("/conductores/{conductor_id}/resenas-recibidas")
def historial_conductor(conductor_id: str, orden: Literal["fecha", "calificacion"] = "fecha",
                        direccion: Literal["asc", "desc"] = "desc"):
    d = ASCENDING if direccion == "asc" else DESCENDING
    sort = [("fecha_creacion", d)] if orden == "fecha" else [("calificacion", d), ("fecha_creacion", DESCENDING)]
    docs = list(resenas.find({"conductor_id": conductor_id}).sort(sort))
    for x in docs:
        x["respondida"] = bool(x.get("respuesta"))
    return limpiar(docs)


# ===========================================================================
# CONSULTAS (RFC) - reemplazar por los pipelines finales de la Parte 4
# ===========================================================================

# RFC1 - Top 10 conductores por calificación promedio en un período (filtro por localidad de origen)
@app.get("/consultas/top-conductores")
def top_conductores(desde: Optional[str] = None, hasta: Optional[str] = None,
                    localidad: Optional[int] = None):
    match = {"estado": {"$in": VISIBLES}, **filtro_fechas("fecha_creacion", desde, hasta)}
    if localidad is not None:
        match["localidad_origen_id"] = localidad
    pipeline = [
        {"$match": match},
        {"$group": {
            "_id": "$conductor_id",
            "promedio": {"$avg": "$calificacion"},
            "total_resenas": {"$sum": 1},
            "viajes": {"$addToSet": "$viaje_id"},
        }},
        # viajes_completados = viajes distintos con reseña en el período. Si se necesitan TODOS los
        # viajes completados (incluso sin reseña), ese conteo sale de Oracle (VIAJE).
        {"$project": {"_id": 0, "conductor_id": "$_id", "promedio": 1,
                      "total_resenas": 1, "viajes_completados": {"$size": "$viajes"}}},
        {"$sort": {"promedio": -1, "total_resenas": -1}},
        {"$limit": 10},
    ]
    filas = list(resenas.aggregate(pipeline))
    for f in filas:
        f["promedio"] = r2(f["promedio"])
    return filas


# RFC2 - Evolución mensual de la calificación de un conductor en un año
@app.get("/consultas/evolucion/{conductor_id}")
def evolucion(conductor_id: str, anio: int = Query(..., ge=2000, le=2100)):
    pipeline = [
        {"$match": {"conductor_id": conductor_id, "estado": {"$in": VISIBLES},
                    "fecha_creacion": {"$gte": datetime(anio, 1, 1), "$lt": datetime(anio + 1, 1, 1)}}},
        {"$group": {"_id": {"$month": "$fecha_creacion"}, "promedio": {"$avg": "$calificacion"},
                    "total": {"$sum": 1}}},
        {"$sort": {"_id": 1}},
    ]
    por_mes = {r["_id"]: r for r in resenas.aggregate(pipeline)}
    return [{"mes": m, "promedio": r2(por_mes[m]["promedio"]) if m in por_mes else None,
             "total": por_mes[m]["total"] if m in por_mes else 0} for m in range(1, 13)]


# RFC3 - Comparativo de conductores de una universidad vs. promedio zonal
# Promedio zonal de un conductor = promedio de las localidades donde opera, ponderado por sus reseñas
# (un conductor puede salir de varias localidades).
@app.get("/consultas/universidad")
def comparativo_universidad(universidad: str):
    visibles = {"estado": {"$in": VISIBLES}}
    prom_localidad = {z["_id"]: z["promedio"] for z in resenas.aggregate([
        {"$match": visibles},
        {"$group": {"_id": "$localidad_origen_id", "promedio": {"$avg": "$calificacion"}}},
    ])}
    pipeline = [
        {"$match": {"conductor_universidad": universidad, **visibles}},
        {"$group": {
            "_id": "$conductor_id",
            "promedio": {"$avg": "$calificacion"},
            "total_resenas": {"$sum": 1},
            "con_respuesta": {"$sum": {"$cond": [{"$ifNull": ["$respuesta", False]}, 1, 0]}},
            "localidades": {"$push": "$localidad_origen_id"},
        }},
        {"$sort": {"promedio": -1}},
    ]
    filas = []
    for r in resenas.aggregate(pipeline):
        zonales = [prom_localidad[l] for l in r["localidades"] if prom_localidad.get(l) is not None]
        prom_zona = sum(zonales) / len(zonales) if zonales else None
        filas.append({
            "conductor_id": r["_id"],
            "localidades": sorted({l for l in r["localidades"] if l is not None}),
            "promedio": r2(r["promedio"]),
            "total_resenas": r["total_resenas"],
            "pct_respuesta": round(100 * r["con_respuesta"] / r["total_resenas"], 1),
            "promedio_zonal": r2(prom_zona),
            "bajo_promedio_zonal": prom_zona is not None and r["promedio"] < prom_zona,
        })
    return filas


# Valores presentes en Mongo (por si se quieren usar en filtros; en APEX es mejor la LOV de Oracle)
@app.get("/catalogos")
def catalogos():
    return {"localidades": sorted(z for z in resenas.distinct("localidad_origen_id") if z is not None),
            "universidades": sorted(u for u in resenas.distinct("conductor_universidad") if u)}


# ===========================================================================
# ANALÍTICA (RFA)
# ===========================================================================

# RFA1 - Tablero del conductor (con rango de fechas se calcula sobre las reseñas; sin rango,
# los totales coinciden con perfiles_reputacion)
@app.get("/tableros/conductor/{conductor_id}")
def tablero_conductor(conductor_id: str, desde: Optional[str] = None, hasta: Optional[str] = None):
    match = {"conductor_id": conductor_id, **filtro_fechas("fecha_creacion", desde, hasta)}
    pipeline = [
        {"$match": match},
        {"$facet": {
            "resumen": [{"$group": {
                "_id": None,
                "total": {"$sum": 1},
                "eliminadas": {"$sum": {"$cond": [{"$eq": ["$estado", ELIMINADA]}, 1, 0]}},
                "respondidas": {"$sum": {"$cond": [{"$ifNull": ["$respuesta", False]}, 1, 0]}},
                "suma_visibles": {"$sum": {"$cond": [{"$ne": ["$estado", ELIMINADA]}, "$calificacion", 0]}},
                "n_visibles": {"$sum": {"$cond": [{"$ne": ["$estado", ELIMINADA]}, 1, 0]}},
            }}],
            "evolucion": [
                {"$match": {"estado": {"$ne": ELIMINADA}}},
                {"$group": {"_id": {"anio": {"$year": "$fecha_creacion"}, "mes": {"$month": "$fecha_creacion"}},
                            "promedio": {"$avg": "$calificacion"}, "total": {"$sum": 1}}},
                {"$sort": {"_id.anio": 1, "_id.mes": 1}},
            ],
        }},
    ]
    out = list(resenas.aggregate(pipeline))[0]
    r = out["resumen"][0] if out["resumen"] else {"total": 0, "eliminadas": 0, "respondidas": 0,
                                                  "suma_visibles": 0, "n_visibles": 0}
    return {
        "promedio_general": r2(r["suma_visibles"] / r["n_visibles"]) if r["n_visibles"] else None,
        "total_resenas": r["total"],
        "pct_respondidas": round(100 * r["respondidas"] / r["total"], 1) if r["total"] else 0,
        "eliminadas": r["eliminadas"],
        "evolucion": [{"periodo": f"{e['_id']['anio']}-{e['_id']['mes']:02d}", "promedio": r2(e["promedio"]),
                       "total": e["total"]} for e in out["evolucion"]],
    }


# RFA2 - Tablero del pasajero
@app.get("/tableros/pasajero/{pasajero_id}")
def tablero_pasajero(pasajero_id: str, desde: Optional[str] = None, hasta: Optional[str] = None):
    rango = filtro_fechas("fecha_creacion", desde, hasta)
    escritas = list(resenas.aggregate([
        {"$match": {"pasajero_id": pasajero_id, **rango}},
        {"$group": {"_id": None, "total": {"$sum": 1}, "promedio_otorgado": {"$avg": "$calificacion"},
                    "con_respuesta": {"$sum": {"$cond": [{"$ifNull": ["$respuesta", False]}, 1, 0]}}}},
    ]))
    recibidas = list(calificaciones.aggregate([
        {"$match": {"pasajero_id": pasajero_id, **rango}},
        {"$group": {"_id": None, "promedio": {"$avg": "$puntuacion"}, "total": {"$sum": 1}}},
    ]))
    e = escritas[0] if escritas else {"total": 0, "promedio_otorgado": None, "con_respuesta": 0}
    c = recibidas[0] if recibidas else {"promedio": None, "total": 0}
    return {
        "total_resenas_escritas": e["total"],
        "promedio_otorgado": r2(e["promedio_otorgado"]),
        "resenas_con_respuesta": e["con_respuesta"],
        "promedio_recibido": r2(c["promedio"]),
        "calificaciones_recibidas": c["total"],
    }
