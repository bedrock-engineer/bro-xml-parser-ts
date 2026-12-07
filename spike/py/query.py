# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Step 5: questions across BRO documents, asked of the Parquet tables with DuckDB.
Column units come from the Frictionless package (`bro:unit`), not from the query.

    uv run spike/py/query.py
"""

import json
from pathlib import Path

import duckdb

OUT = Path(__file__).resolve().parent.parent / "out" / "parquet"


def unit(package: str, resource: str, field: str) -> str:
    descriptor = json.loads((OUT / package / "datapackage.json").read_text())
    for r in descriptor["resources"]:
        if r["path"] == f"{resource}.parquet":
            return next(f.get("bro:unit", "?") for f in r["schema"]["fields"] if f["name"] == field)
    raise KeyError(resource)


def table(package: str, resource: str) -> str:
    return f"'{OUT / package / resource}.parquet'"


cpt, result = table("cpt", "cpt"), table("cpt", "conePenetrometerSurvey_conePenetrationTest_cptResult")
print(f"CPTs: location, depth reached ({unit('cpt', 'conePenetrometerSurvey_conePenetrationTest_cptResult', 'penetrationLength')}) "
      f"and mean cone resistance ({unit('cpt', 'conePenetrometerSurvey_conePenetrationTest_cptResult', 'coneResistance')})")
print(duckdb.sql(f"""
  select c.broId, round(c.standardizedLocation_location_x, 5) as lon, round(c.standardizedLocation_location_y, 5) as lat,
         max(r.penetrationLength) as depth, round(avg(r.coneResistance), 2) as mean_qc, count(*) as rows
  from {cpt} c join {result} r on r.cpt_broId = c.broId
  group by all order by depth desc"""))

interval = table("bhrgt", "boreholeSampleAnalysis_investigatedInterval")
water = table("bhrgt", "boreholeSampleAnalysis_investigatedInterval_waterContentDetermination_determinationResult")
print(f"BHR-GT: water content ({unit('bhrgt', 'boreholeSampleAnalysis_investigatedInterval_waterContentDetermination_determinationResult', 'waterContent')}) "
      f"by depth ({unit('bhrgt', 'boreholeSampleAnalysis_investigatedInterval', 'beginDepth')}), first rows")
print(duckdb.sql(f"""
  select i.bhrgt_broId, i.beginDepth, i.endDepth, w.waterContent, w.dryingTemperature
  from {interval} i join {water} w using (bhrgt_broId, boreholeSampleAnalysis_investigatedInterval_index)
  order by 1, 2 limit 8"""))


def domain(package: str, resource: str, field: str) -> str:
    descriptor = json.loads((OUT / package / "datapackage.json").read_text())
    r = next(r for r in descriptor["resources"] if r["path"] == f"{resource}.parquet")
    return next(f["bro:domain"] for f in r["schema"]["fields"] if f["name"] == field)


refcodes = table("cpt", "refcodes")
print("CPT codes with their BRO descriptions (refcodes joined on each column's bro:domain)")
print(duckdb.sql(f"""
  select c.broId, c.conePenetrometerSurvey_qualityClass as qualityClass, q.description as qualityClass_description,
         c.conePenetrometerSurvey_cptMethod as cptMethod, m.description as cptMethod_description
  from {cpt} c
  left join {refcodes} q on q.domain = '{domain("cpt", "cpt", "conePenetrometerSurvey_qualityClass")}'
                        and q.code = c.conePenetrometerSurvey_qualityClass
  left join {refcodes} m on m.domain = '{domain("cpt", "cpt", "conePenetrometerSurvey_cptMethod")}'
                        and m.code = c.conePenetrometerSurvey_cptMethod
  order by 1"""))
