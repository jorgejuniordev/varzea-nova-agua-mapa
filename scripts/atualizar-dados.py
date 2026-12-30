#!/usr/bin/env python3
"""Download SIAGAS wells, IBGE boundary and SGB geology for Várzea Nova."""

from __future__ import annotations

import json
import os
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "data")
UA = {"User-Agent": "Mozilla/5.0 varzea-nova-agua-mapa"}
KEEP = [
    "idt_ponto",
    "latitude",
    "longitude",
    "nome_municipio",
    "local_ponto",
    "nome_ponto",
    "natureza_ponto",
    "tipo_situacao",
    "uso_agua",
    "aquifero",
    "profundidade_m",
    "ph",
    "condutiv_eletrica_micro_s",
    "nivel_dinamico_m",
    "nivel_estatico_m",
    "vazao_especifica_m3_h",
    "data_perfuracao",
    "data_cadastro",
]


def get(url: str, timeout: int = 90) -> bytes:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return response.read()


def write_json(name: str, payload: object) -> None:
    path = os.path.join(OUT, name)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
    print(name, os.path.getsize(path))


def bbox_of(geojson: dict) -> str:
    coords: list[list[float]] = []

    def walk(node: object) -> None:
        if isinstance(node, list) and node and isinstance(node[0], (int, float)):
            coords.append(node)  # type: ignore[arg-type]
            return
        if isinstance(node, list):
            for child in node:
                walk(child)

    for feature in geojson.get("features", []):
        walk(feature["geometry"]["coordinates"])
    lons = [c[0] for c in coords]
    lats = [c[1] for c in coords]
    return f"{min(lons)},{min(lats)},{max(lons)},{max(lats)}"


def main() -> None:
    os.makedirs(OUT, exist_ok=True)

    wells = json.loads(
        get(
            "https://geoservicos.sgb.gov.br/ogcapi/collections/hidrologia/hidrogeologia/siagas/items"
            "?f=json&limit=500&geocodigo_municipio=2933158"
        )
    )
    clean = {"type": "FeatureCollection", "features": []}
    for feature in wells.get("features", []):
        props = feature.get("properties") or {}
        geom = feature.get("geometry")
        if not geom:
            lat, lon = props.get("latitude"), props.get("longitude")
            if lat is None or lon is None:
                continue
            geom = {"type": "Point", "coordinates": [lon, lat]}
        clean["features"].append(
            {
                "type": "Feature",
                "geometry": geom,
                "properties": {key: props.get(key) for key in KEEP},
            }
        )
    write_json("pocos-siagas.geojson", clean)

    limit = json.loads(
        get(
            "https://servicodados.ibge.gov.br/api/v3/malhas/municipios/2933158"
            "?formato=application/vnd.geo+json"
        )
    )
    write_json("limite-varzea-nova.geojson", limit)
    bbox = bbox_of(limit)

    try:
        geology = json.loads(
            get(
                "https://geoservicos.sgb.gov.br/ogcapi/collections/geologia/"
                f"litoestratigrafia/1000000/items?f=json&limit=500&bbox={bbox}"
            )
        )
    except Exception:
        query = urllib.parse.urlencode(
            {
                "where": "1=1",
                "geometry": bbox,
                "geometryType": "esriGeometryEnvelope",
                "inSR": 4326,
                "spatialRel": "esriSpatialRelIntersects",
                "outFields": "*",
                "outSR": 4326,
                "f": "geojson",
            }
        )
        geology = json.loads(
            get(
                "https://geoportal.sgb.gov.br/server/rest/services/geologia/"
                f"litoestratigrafia_1000000/MapServer/0/query?{query}"
            )
        )

    slim = {"type": "FeatureCollection", "features": []}
    for feature in geology.get("features", []):
        props = feature.get("properties") or {}
        slim["features"].append(
            {
                "type": "Feature",
                "geometry": feature.get("geometry"),
                "properties": {
                    "nome": props.get("nome") or props.get("NOME") or props.get("sigla") or props.get("SIGLA"),
                    "sigla": props.get("sigla") or props.get("SIGLA"),
                    "nome_pai": props.get("nome_pai") or props.get("NOME_PAI"),
                    "litotipos": props.get("litotipos") or props.get("LITOTIPOS"),
                },
            }
        )
    write_json("geologia.geojson", slim)


if __name__ == "__main__":
    main()
