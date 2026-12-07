# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["lxml>=5", "jsonschema>=4.23", "pyarrow>=17", "duckdb>=1.1", "frictionless[parquet]>=5.18"]
# ///
"""
Step 5: the relational projection. Derives tables from the IR alone, reads BRO/XML
files with the IR reader (bro_ir.py), and writes one Parquet file per table plus a
Frictionless `datapackage.json` describing them.

    uv run spike/py/project.py cpt [file.xml ...]   # default: every fixture of the type

Projection rules (the IR says how to read BRO; these are our choices):

- The registration object is one row per document, keyed by `broId`.
- Every array (of objects, of leaves, or a CSV block) is a child table, named by
  its field path from the parent table. Its key is the document's `broId` (as
  `<root>_broId`) plus the 1-based position in each enclosing array
  (`<table>_index`).
- A nested single object is flattened into its table; column names join the field
  path with `_`.
- A partial date is a string column plus `<name>_voidReason` (BRO's reason the
  date is unknown, e.g. `onbekend`).
- A quantity is a number column with `bro:unit`; a code is its code, with the
  codelist as `bro:domain`. The codelists the package uses are one `refcodes`
  table (`domain`, `code`, `description`, `imbro`, `imbroA`), so a code column's
  meaning is a join on (`bro:domain`, code); a measure without a fixed unit is `<name>` plus
  `<name>_uom`; a location is `<name>_x`, `<name>_y`, `<name>_epsg`, declared as a
  geometry on the table (`bro:geometries`).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

sys.path.insert(0, str(Path(__file__).parent))
from bro_ir import SPIKE, Reader, codelist  # noqa: E402

FIXTURE_DIRS = {
    "cpt": ["cpt"],
    "bhrgt": ["bhr-gt", "BHR-GT-BMA"],
    "bhrg": ["bhr-g"],
    "gmw": ["gmw"],
    "gld": ["gld"],
}

ARROW = {"string": pa.string(), "number": pa.float64(), "integer": pa.int64(), "boolean": pa.bool_()}


def is_array(s: dict) -> bool:
    return s.get("type") == "array"


def is_object(s: dict) -> bool:
    t = s.get("type")
    return "properties" in s and (t == "object" or (isinstance(t, list) and "object" in t))


class Table:
    def __init__(self, name: str, path: list[str], parent: Table | None):
        self.name = name
        self.path = path  # field path from the root, for naming and messages
        self.parent = parent
        if parent is None:
            self.keys = ["broId"]
        else:
            # The document key is named after the root table, so it cannot clash with
            # an item's own `broId` (GLD's monitoring net has one).
            root = parent
            while root.parent:
                root = root.parent
            inherited = [f"{root.name}_broId" if k == "broId" else k for k in parent.keys]
            self.keys = inherited + [f"{name}_index"]
        self.fields: list[dict] = [
            {"name": k, "type": "integer" if k.endswith("_index") else "string", "constraints": {"required": True}}
            for k in self.keys
        ]
        self.geometries: list[dict] = []
        self.rows: list[dict] = []


class Projection:
    """Tables and columns from the IR; then rows from documents read with it."""

    def __init__(self, ir: dict, root_name: str):
        self.ir = ir
        self.defs = ir.get("$defs", {})
        self.tables: list[Table] = []
        self.domains: set[str] = set()
        self.mismatched: set[tuple[str, str]] = set()  # (bro:domain, a document's codeSpace)
        self.root = self._table(root_name, [], None)
        self.plan = self._columns(ir, self.root, [], mandatory=True)

    # -- schema → tables -----------------------------------------------------

    def _table(self, name: str, path: list[str], parent: Table | None) -> Table:
        if name in {t.name for t in self.tables}:
            raise ValueError(f"Two tables named {name}")
        table = Table(name, path, parent)
        self.tables.append(table)
        return table

    def _add(self, table: Table, name: str, ftype: str, required: bool, **extra) -> None:
        field = {"name": name, "type": ftype, **extra}
        if required:
            field["constraints"] = {"required": True}
        table.fields.append(field)

    def _columns(self, s: dict, table: Table, prefix: list[str], mandatory: bool) -> list:
        """Columns for an object's properties; returns a plan used to flatten values."""
        plan = []
        for key, field in s["properties"].items():
            name = "_".join(prefix + [key]) if prefix else key
            if table.parent is None and name == "broId":
                plan.append(("key", key))
                continue
            # NOT NULL only when the XSD guarantees a value: mandatory, not nillable
            # (`xsi:nil`), not omitted, and not a date (a BRO date may be a voidReason).
            occurs = field.get("bro:occurs", "1..1")
            required = (
                mandatory
                and occurs.split("..")[0] != "0"
                and not field.get("bro:nillable")
                and field.get("bro:presence") != "omit"
                and field.get("bro:decode") != "date"
            )
            if is_array(field):
                rel = "_".join(prefix + [key])
                child = self._table(
                    rel if table.parent is None else f"{table.name}_{rel}", table.path + prefix + [key], table
                )
                if "bro:decoder" in field:
                    row = self.defs[field["items"]["$ref"].split("/")[-1]]
                    for col, cs in row["properties"].items():
                        unit = {"bro:unit": cs["bro:unit"]} if "bro:unit" in cs else {}
                        self._add(child, col, [t for t in cs["type"] if t != "null"][0], False, **unit)
                    plan.append(("rows", key, child, "csv", None))
                elif is_object(field["items"]):
                    plan.append(("rows", key, child, "object", self._columns(field["items"], child, [], True)))
                else:
                    plan.append(("rows", key, child, "leaf", self._leaf(field["items"], child, "value", True)))
            elif is_object(field):
                sub = self._columns(field, table, prefix + [key], required)
                plan.append(("object", key, sub))
            else:
                plan.append(("leaf", key, self._leaf(field, table, name, required)))
        return plan

    def _leaf(self, s: dict, table: Table, name: str, required: bool) -> list:
        decode = s["bro:decode"]
        if decode == "gmlLocation":
            for axis in ("x", "y"):
                self._add(table, f"{name}_{axis}", "number", False)
            self._add(table, f"{name}_epsg", "string", False)
            table.geometries.append({"name": name, "x": f"{name}_x", "y": f"{name}_y", "crs": f"{name}_epsg"})
            return [("location", name)]
        if decode == "code":
            extra = {"bro:domain": s["bro:domain"]} if "bro:domain" in s else {}
            self._add(table, name, "string", required, **extra)
            if "bro:domain" in s:
                self.domains.add(s["bro:domain"])
                return [("code", name, s["bro:domain"])]
            self._add(table, f"{name}_codeSpace", "string", False)
            return [("code+space", name)]
        if decode == "measure":
            self._add(table, name, "number", required)
            self._add(table, f"{name}_uom", "string", False)
            return [("measure", name)]
        if decode == "quantity":
            self._add(table, name, "number", required, **{"bro:unit": s["bro:unit"]})
            return [("plain", name)]
        if decode == "date" and "bro:voidReason" in s:
            self._add(table, name, "string", False, **{"bro:format": "bro-date"})
            self._add(table, f"{name}_voidReason", "string", False)
            return [("voidable", name)]
        ftype = {"number": "number", "integer": "integer", "boolean": "boolean"}.get(decode, "string")
        extra = {"bro:format": "bro-date"} if decode == "date" else {}
        self._add(table, name, ftype, required, **extra)
        return [("plain", name)]

    # -- values → rows -------------------------------------------------------

    def add_document(self, value: dict) -> None:
        row = {"broId": value["broId"]}
        self._fill(value, self.plan, self.root, row, {f"{self.root.name}_broId": value["broId"]})
        self.root.rows.append(row)

    def _fill(self, value: dict | None, plan: list, table: Table, row: dict, keys: dict) -> None:
        for step in plan:
            kind, key = step[0], step[1]
            v = value.get(key) if value else None
            if kind == "key":
                continue
            if kind == "leaf":
                self._fill_leaf(v, step[2], row)
            elif kind == "object":
                self._fill(v, step[2], table, row, keys)
            elif kind == "rows":
                child, mode, sub = step[2], step[3], step[4]
                for i, item in enumerate(v or [], start=1):
                    child_keys = {**keys, f"{child.name}_index": i}
                    child_row = dict(child_keys)
                    if mode == "csv":
                        child_row.update(item)  # a CSV row is already flat
                    elif mode == "object":
                        self._fill(item, sub, child, child_row, child_keys)
                    else:
                        self._fill_leaf(item, sub, child_row)
                    child.rows.append(child_row)

    def _fill_leaf(self, v, leaf_plan: list, row: dict) -> None:
        kind, name = leaf_plan[0][:2]
        if kind == "location":
            row[f"{name}_x"] = v["x"] if v else None
            row[f"{name}_y"] = v["y"] if v else None
            row[f"{name}_epsg"] = v["epsg"] if v else None
        elif kind == "code":
            row[name] = v["code"] if v else None
            if v and v["codeSpace"] != leaf_plan[0][2]:
                self.mismatched.add((leaf_plan[0][2], v["codeSpace"]))
        elif kind == "code+space":
            row[name] = v["code"] if v else None
            row[f"{name}_codeSpace"] = v["codeSpace"] if v else None
        elif kind == "measure":
            row[name] = v["value"] if v else None
            row[f"{name}_uom"] = v["uom"] if v else None
        elif kind == "voidable":
            row[name] = v if isinstance(v, str) else None
            row[f"{name}_voidReason"] = v["voidReason"] if isinstance(v, dict) else None
        else:
            row[name] = v

    # -- output --------------------------------------------------------------

    def write(self, out: Path, title: str) -> dict:
        out.mkdir(parents=True, exist_ok=True)
        for stale in out.glob("*.parquet"):
            stale.unlink()
        resources = []
        for t in self.tables:
            schema = pa.schema([(f["name"], ARROW[f["type"]]) for f in t.fields])
            columns = {f["name"]: [r.get(f["name"]) for r in t.rows] for f in t.fields}
            pq.write_table(pa.table(columns, schema=schema), out / f"{t.name}.parquet")
            resource = {
                "name": t.name.lower(),
                "path": f"{t.name}.parquet",
                "format": "parquet",
                "schema": {"fields": t.fields, "primaryKey": t.keys},
            }
            if t.parent:
                resource["schema"]["foreignKeys"] = [
                    {
                        "fields": t.keys[:-1],
                        "reference": {"resource": t.parent.name.lower(), "fields": t.parent.keys},
                    }
                ]
            if t.geometries:
                resource["bro:geometries"] = t.geometries
            resources.append(resource)
        resources.append(self._write_refcodes(out))
        package = {"name": title.lower(), "title": f"BRO {title.upper()}", "resources": resources}
        (out / "datapackage.json").write_text(json.dumps(package, indent=2))
        return package


    def _write_refcodes(self, out: Path) -> dict:
        """The codelists this package's code columns name, as one lookup table."""
        rows = []
        self.unpublished = sorted(d for d in self.domains if codelist(d) is None)
        for domain in sorted(self.domains - set(self.unpublished)):
            for c in codelist(domain)["codes"]:
                rows.append({"domain": domain, **c})
        fields = [
            {"name": "domain", "type": "string", "constraints": {"required": True}},
            {"name": "code", "type": "string", "constraints": {"required": True}},
            {"name": "description", "type": "string"},
            {"name": "imbro", "type": "boolean", "description": "May be used under quality regime IMBRO"},
            {"name": "imbroA", "type": "boolean", "description": "May be used under quality regime IMBRO/A"},
        ]
        schema = pa.schema([(f["name"], ARROW[f["type"]]) for f in fields])
        pq.write_table(pa.table({f["name"]: [r[f["name"]] for r in rows] for f in fields}, schema=schema),
                       out / "refcodes.parquet")
        return {
            "name": "refcodes",
            "path": "refcodes.parquet",
            "format": "parquet",
            "description": "BRO reference codes (publiek.broservices.nl/bro/refcodes) for the code columns' bro:domain",
            "schema": {"fields": fields, "primaryKey": ["domain", "code"]},
        }


def main() -> None:
    target = sys.argv[1]
    ir = json.loads((SPIKE / "ir" / f"{target}.schema.json").read_text())
    files = [Path(p) for p in sys.argv[2:]] or sorted(
        p for d in FIXTURE_DIRS[target] for p in (SPIKE.parent / "test" / "fixtures" / d).glob("*.xml")
    )
    projection = Projection(ir, target)
    reader = Reader(ir)
    seen: dict[str, Path] = {}
    for f in files:
        value = reader.read(f.read_bytes())
        value.pop("warnings", None)
        if value["broId"] in seen:  # one row per registration object
            print(f"  skipped {f.name}: {value['broId']} already read from {seen[value['broId']].parent.name}/")
            continue
        seen[value["broId"]] = f
        projection.add_document(value)
    out = SPIKE / "out" / "parquet" / target
    projection.write(out, target)
    for domain in projection.unpublished:
        print(f"  no published codelist for {domain}")
    for domain, space in sorted(projection.mismatched):
        print(f"  codeSpace {space} where the XSD fixes {domain}")
    filled = [t for t in projection.tables if t.rows]
    print(f"{target}: {len(seen)} documents → {len(projection.tables)} tables ({len(filled)} with rows), "
          f"{sum(len(t.fields) for t in projection.tables)} columns, {sum(len(t.rows) for t in projection.tables)} rows → {out.relative_to(SPIKE.parent)}")


if __name__ == "__main__":
    main()
