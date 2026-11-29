"""Validador mínimo de $jsonSchema (subconjunto usado en schemas/validadores_parte1.json).

mongomock no aplica validadores de colección, así que las pruebas usan esto para comprobar que
cada documento que escribe la API sería aceptado por Atlas.
"""
from datetime import datetime

from bson import ObjectId


def tipo_bson(v):
    if isinstance(v, bool):
        return "bool"
    if isinstance(v, int):
        return "int" if -2**31 <= v < 2**31 else "long"
    if isinstance(v, float):
        return "double"
    if isinstance(v, str):
        return "string"
    if isinstance(v, datetime):
        return "date"
    if isinstance(v, ObjectId):
        return "objectId"
    if isinstance(v, dict):
        return "object"
    if isinstance(v, list):
        return "array"
    if v is None:
        return "null"
    return type(v).__name__


def validar_schema(doc, schema, ruta="$"):
    errores = []
    if "bsonType" in schema:
        permitidos = schema["bsonType"] if isinstance(schema["bsonType"], list) else [schema["bsonType"]]
        if tipo_bson(doc) not in permitidos:
            return [f"{ruta}: tipo {tipo_bson(doc)} no está en {permitidos}"]
    if "enum" in schema and doc not in schema["enum"]:
        errores.append(f"{ruta}: {doc!r} no está en {schema['enum']}")
    if isinstance(doc, (int, float)) and not isinstance(doc, bool):
        if "minimum" in schema and doc < schema["minimum"]:
            errores.append(f"{ruta}: {doc} < {schema['minimum']}")
        if "maximum" in schema and doc > schema["maximum"]:
            errores.append(f"{ruta}: {doc} > {schema['maximum']}")
    if isinstance(doc, str):
        if "minLength" in schema and len(doc) < schema["minLength"]:
            errores.append(f"{ruta}: longitud {len(doc)} < {schema['minLength']}")
        if "maxLength" in schema and len(doc) > schema["maxLength"]:
            errores.append(f"{ruta}: longitud {len(doc)} > {schema['maxLength']}")
    if isinstance(doc, dict):
        props = schema.get("properties", {})
        for r in schema.get("required", []):
            if r not in doc:
                errores.append(f"{ruta}: falta el campo obligatorio '{r}'")
        if schema.get("additionalProperties") is False:
            extra = [k for k in doc if k not in props]
            if extra:
                errores.append(f"{ruta}: campos no permitidos {extra}")
        for k, v in doc.items():
            if k in props:
                errores += validar_schema(v, props[k], f"{ruta}.{k}")
    return errores


def _cumple_expresion(doc, expr):
    """Soporta lo que usa el validador de resenas: $or, $ne, $exists."""
    if "$or" in expr:
        return any(_cumple_expresion(doc, e) for e in expr["$or"])
    for campo, cond in expr.items():
        if isinstance(cond, dict):
            if "$ne" in cond and doc.get(campo) == cond["$ne"]:
                return False
            if "$exists" in cond and (campo in doc) != cond["$exists"]:
                return False
        elif doc.get(campo) != cond:
            return False
    return True


def validar(doc, validador):
    if "$and" in validador:
        errores = []
        for parte in validador["$and"]:
            errores += validar(doc, parte)
        return errores
    if "$jsonSchema" in validador:
        return validar_schema(doc, validador["$jsonSchema"])
    return [] if _cumple_expresion(doc, validador) else [f"no cumple la expresión {validador}"]
