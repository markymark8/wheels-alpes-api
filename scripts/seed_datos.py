
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import main

random.seed(2026)
db = main.db

# Misma lista que usamos en el SQL de la entrega pasada
LOC = ['Usaquen', 'Chapinero', 'Suba', 'Engativa', 'Fontibon', 'Kennedy', 'Teusaquillo', 'Barrios Unidos']
NOM = ['Juan', 'Maria', 'Carlos', 'Laura', 'Andres', 'Camila', 'Santiago', 'Valentina', 'Daniel', 'Sofia',
       'Felipe', 'Isabela', 'Sebastian', 'Daniela', 'Nicolas', 'Paula', 'Mateo', 'Carolina', 'David', 'Natalia']
APE = ['Garcia', 'Rodriguez', 'Martinez', 'Lopez', 'Gonzalez', 'Perez', 'Sanchez', 'Ramirez', 'Torres', 'Diaz',
       'Vargas', 'Castro', 'Rojas', 'Moreno', 'Jimenez', 'Ortiz', 'Gutierrez', 'Herrera', 'Mendoza', 'Cardenas']
UNIV = ['Universidad de los Andes', 'Pontificia Universidad Javeriana', 'Universidad Nacional',
        'Universidad del Rosario', 'Universidad Externado']


def pl(lista, i): 
    return lista[i - 1]


def conductor(c):
    return {"id": "91000000" + str(c).zfill(2),
            "nombre": f"{pl(NOM, c)} {pl(APE, c)} {pl(APE, (c * 7) % 20 + 1)}",
            "universidad": pl(UNIV, c % 5 + 1)}


def pasajero(p):
    return {"id": "9200000" + str(p).zfill(3),
            "nombre": f"{pl(NOM, p % 20 + 1)} {pl(APE, (p * 3) % 20 + 1)} {pl(APE, (p * 11) % 20 + 1)}"}


def viajes_completados():
    """{id_viaje: {conductor, localidad, fecha}} para los viajes COMPLETADO de poblacion.sql."""
    out = {}
    for c in range(1, 21):
        for t in range(0, 4):
            vid = 1000 + (c - 1) * 6 + t + 1
            dias = t * 14 + c % 7
            horas = 6 + c % 6
            out[vid] = {"c": c, "localidad": (c + t) % 8 + 1,
                        "fecha": datetime(2026, 8, 24, tzinfo=timezone.utc) + timedelta(days=dias, hours=horas)}
    return out


def solicitudes_aceptadas(viajes):
    """[(id_viaje, p)] con solicitud ACEPTADA sobre viajes completados (lógica de poblacion.sql)."""
    pares = []
    for c in range(1, 21):
        for k in range(0, 15):
            t = k % 5
            vid = 1000 + (c - 1) * 6 + t + 1
            if vid in viajes:
                pares.append((vid, (((c - 1) * 7 + k) % 150) + 1))
    return pares


COMENTARIOS = {
    5: ["Excelente viaje, muy puntual", "Súper amable y maneja con cuidado", "Recomendadísimo"],
    4: ["Buen viaje, todo bien", "Puntual, la música un poco alta", "Muy cómodo el carro"],
    3: ["Viaje normal", "Llegó 10 minutos tarde", "Correcto, sin más"],
    2: ["Manejo algo brusco", "Tardó mucho en llegar al punto de encuentro"],
    1: ["Muy mala experiencia", "No respetó la ruta acordada"],
}
RESPUESTAS = ["¡Gracias por tu comentario!", "Gracias, tendré en cuenta la observación.",
              "Lamento la demora, no volverá a pasar."]


def main_seed():
    if "--borrar" in sys.argv:
        for col in ("resenas", "calificaciones_pasajero", "perfiles_reputacion"):
            db[col].delete_many({})
        print("Colecciones vaciadas")

    viajes = viajes_completados()
    pares = solicitudes_aceptadas(viajes)
    sesgo = {c: random.uniform(-1.2, 0.8) for c in range(1, 21)}

    resenas, califs = [], []
    for vid, p in pares:
        v = viajes[vid]
        cond, pas = conductor(v["c"]), pasajero(p)

        if random.random() < 0.8:
            cal = max(1, min(5, round(random.gauss(4 + sesgo[v["c"]], 0.9))))
            creada = v["fecha"] + timedelta(hours=random.randint(2, 72))
            r = {
                "viaje_id": vid, "conductor_id": cond["id"],
                "conductor_universidad": cond["universidad"], "localidad_origen_id": v["localidad"],
                "pasajero_id": pas["id"], "pasajero_nombre": pas["nombre"],
                "calificacion": cal, "comentario": random.choice(COMENTARIOS[cal]),
                "estado": "publicada", "utilidad": random.randint(0, 12), "fecha_creacion": creada,
            }
            if random.random() < 0.4:  # estructura variable: solo algunas tienen respuesta
                r["respuesta"] = {"texto": random.choice(RESPUESTAS), "fecha": creada + timedelta(days=1)}
            x = random.random()
            if x < 0.05:
                r["estado"] = "eliminada"
                r["eliminacion"] = {"eliminada_por": "conductor", "fecha": creada + timedelta(days=2),
                                    "motivo": "Lenguaje ofensivo"}
            elif x < 0.08:
                r["estado"] = "eliminada"
                r["eliminacion"] = {"eliminada_por": "pasajero", "fecha": creada + timedelta(days=3)}
            elif x < 0.15:
                r["estado"] = "destacada"
            resenas.append(r)

        if random.random() < 0.75:
            c = {"viaje_id": vid, "conductor_id": cond["id"], "conductor_nombre": cond["nombre"],
                 "pasajero_id": pas["id"], "puntuacion": random.choice([3, 4, 4, 5, 5, 5]),
                 "fecha_creacion": v["fecha"] + timedelta(hours=random.randint(2, 48))}
            if random.random() < 0.5:
                c["comentario"] = random.choice(["Puntual", "Muy amable", "Llegó tarde", "Buen pasajero"])
            califs.append(c)

    if resenas:
        db.resenas.insert_many(resenas)
    if califs:
        db.calificaciones_pasajero.insert_many(califs)
    n = main.recalcular_todos_los_perfiles()
    print(f"{len(pares)} pares viaje-pasajero válidos en Oracle -> {len(resenas)} reseñas, "
          f"{len(califs)} calificaciones; perfiles: {n['conductores']} conductores, {n['pasajeros']} pasajeros")
  
    pendientes = [(vid, p) for vid, p in pares
                  if not any(r["viaje_id"] == vid and r["pasajero_id"] == pasajero(p)["id"] for r in resenas)]
    if pendientes:
        vid, p = pendientes[0]
        print(f"Para probar RF1: inicie sesión como el pasajero {pasajero(p)['id']} ({pasajero(p)['nombre']}); "
              f"tiene pendiente reseñar el viaje {vid}.")


if __name__ == "__main__":
    main_seed()
