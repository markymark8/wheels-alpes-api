"""Pruebas locales sin Mongo real (usa mongomock). Ejecutar: pytest -q"""
import sys
from pathlib import Path

import mongomock
import pymongo

pymongo.MongoClient = mongomock.MongoClient  # antes de importar main
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from fastapi.testclient import TestClient  # noqa: E402
import main  # noqa: E402
from validador_bson import validar  # noqa: E402
import json  # noqa: E402

main.crear_indices()
c = TestClient(main.app)

# conductor_nombre se envía a propósito: la API debe ignorarlo (no está en el esquema de resenas)
BASE = {"pasajero_nombre": "Laura Gómez Rojas", "conductor_nombre": "Carlos Ruiz",
        "conductor_universidad": "Universidad de los Andes", "localidad_origen_id": 3,
        "calificacion": 4, "comentario": "Viaje puntual"}


def crear(conductor="1012345678", pasajero="1098765432", viaje=2041, **kw):
    body = {**BASE, "viaje_id": viaje, "pasajero_id": pasajero, **kw}
    return c.post(f"/conductores/{conductor}/resenas", json=body)


def test_flujo_completo():
    r = crear()
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    assert c.get("/conductores/1012345678/perfil").json()["total_calificaciones"] == 1
    assert crear().status_code == 409                                     # RF1 duplicado
    assert crear(viaje=2042, calificacion=9).status_code == 422           # rango 1-5
    # RF2
    ed = c.put(f"/resenas/{rid}", json={"pasajero_id": "1098765432", "calificacion": 5, "comentario": "Excelente"})
    assert ed.status_code == 200 and "fecha_edicion" in ed.json() and "conductor_nombre" not in ed.json()
    assert c.get("/conductores/1012345678/perfil").json()["promedio_calificacion"] == 5
    assert c.put(f"/resenas/{rid}", json={"pasajero_id": "otro", "calificacion": 5,
                                          "comentario": "x"}).status_code == 403
    # RF7
    assert c.put(f"/resenas/{rid}/respuesta", json={"conductor_id": "1012345678", "texto": "Gracias"}).status_code == 200
    assert c.get("/conductores/1012345678/perfil").json()["total_respuestas"] == 1
    # RF4
    pub = c.get("/conductores/1012345678/resenas?orden=utilidad").json()
    assert pub["total"] == 1 and pub["resenas"][0]["respuesta"]["texto"] == "Gracias"
    # destacar
    assert c.put(f"/resenas/{rid}/destacar", json={"conductor_id": "1012345678"}).json()["estado"] == "destacada"
    # RF8
    e = c.put(f"/resenas/{rid}/eliminar", json={"conductor_id": "1012345678", "motivo": "Lenguaje ofensivo"}).json()
    assert e["estado"] == "eliminada" and e["eliminacion"]["eliminada_por"] == "conductor" and e["eliminacion"]["fecha"]
    perfil = c.get("/conductores/1012345678/perfil").json()
    assert perfil["total_calificaciones"] == 0 and perfil["total_eliminadas"] == 1
    # RF2 bloqueado tras eliminación
    assert c.put(f"/resenas/{rid}", json={"pasajero_id": "1098765432", "calificacion": 3,
                                          "comentario": "x"}).status_code == 409
    assert c.get("/conductores/1012345678/resenas").json()["total"] == 0
    # RF5
    h = c.get("/pasajeros/1098765432/resenas").json()
    assert h[0]["estado"] == "eliminada" and h[0]["tiene_respuesta"] is True
    assert c.get("/pasajeros/1098765432/viajes-resenados").json() == [2041]
    # RF9
    assert c.get("/conductores/1012345678/resenas-recibidas?orden=calificacion").json()[0]["respondida"] is True


def test_rf3_y_rf6():
    rid = crear(conductor="C2", pasajero="P2", viaje=200).json()["id"]
    assert c.delete(f"/resenas/{rid}?pasajero_id=P2").json()["eliminacion"]["eliminada_por"] == "pasajero"
    assert c.post("/pasajeros/P2/calificaciones",
                  json={"viaje_id": 200, "conductor_id": "C2", "puntuacion": 5}).status_code == 422  # falta nombre
    body = {"viaje_id": 200, "conductor_id": "C2", "conductor_nombre": "Carlos Ruiz", "puntuacion": 5, "comentario": ""}
    r = c.post("/pasajeros/P2/calificaciones", json=body)
    assert r.status_code == 201 and "comentario" not in r.json()
    assert c.post("/pasajeros/P2/calificaciones", json=body).status_code == 409
    d = c.get("/pasajeros/P2/calificaciones").json()
    assert d["perfil"]["promedio_calificacion"] == 5 and d["perfil"]["distribucion"]["5"] == 1
    assert c.get("/conductores/SIN_RESENAS/perfil").json()["promedio_calificacion"] == 0
    assert c.get("/conductores/C2/calificaciones-hechas").json() == [{"viaje_id": 200, "pasajero_id": "P2"}]


def test_consultas():
    datos = [(5, "C30", 1), (3, "C30", 2), (2, "C31", 1), (5, "C32", 2)]
    for i, (cal, cond, loc) in enumerate(datos):
        crear(conductor=cond, pasajero=f"P5{i}", viaje=300 + i, calificacion=cal, localidad_origen_id=loc,
              conductor_nombre=f"Nombre {cond}")
    top = c.get("/consultas/top-conductores?localidad=1").json()
    assert [t["conductor_id"] for t in top] == ["C30", "C31"] and top[0]["promedio"] == 5
    ev = c.get("/consultas/evolucion/C30?anio=2026").json()
    assert len(ev) == 12
    uni = c.get("/consultas/universidad?universidad=Universidad de los Andes").json()
    c31 = next(u for u in uni if u["conductor_id"] == "C31")
    assert c31["bajo_promedio_zonal"] and c31["promedio_zonal"] == 3.5
    t = c.get("/tableros/conductor/C30").json()
    assert t["total_resenas"] == 2 and t["promedio_general"] == 4
    assert c.get("/tableros/pasajero/P2").json()["promedio_recibido"] == 5
    assert c.post("/admin/recalcular-perfiles").json()["conductores"] >= 3


def test_documentos_cumplen_esquema_parte1():
    """Todo lo que escribieron las pruebas anteriores debe pasar los $jsonSchema reales de la Parte 1."""
    esquemas = json.load(open(Path(__file__).resolve().parents[1] / "schemas" / "validadores_parte1.json"))
    # una respuesta editada y una eliminación con motivo, para cubrir los objetos embebidos
    rid = crear(conductor="C9", pasajero="P9", viaje=900).json()["id"]
    c.put(f"/resenas/{rid}/respuesta", json={"conductor_id": "C9", "texto": "Gracias"})
    c.put(f"/resenas/{rid}/respuesta", json={"conductor_id": "C9", "texto": "Gracias, editado"})
    c.put(f"/resenas/{rid}/eliminar", json={"conductor_id": "C9", "motivo": "Spam"})
    revisados = 0
    for nombre, validador in esquemas.items():
        for doc in main.db[nombre].find():
            errores = validar(doc, validador)
            assert not errores, f"{nombre}: {errores} en {doc}"
            revisados += 1
    assert revisados > 10
