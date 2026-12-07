# /// script
# requires-python = ">=3.11"
# dependencies = ["lxml>=5", "jsonschema>=4.23"]
# ///
"""
A BRO/XML reader driven only by the IR (spike/ir/<type>.schema.json).

It knows nothing about CPT, BHR-GT or any other BRO type: it interprets the JSON
Schema plus the `bro:` vocabulary. Everything type-specific is in the IR.

    uv run spike/py/bro_ir.py spike/ir/cpt.schema.json some-cpt.xml
    uv run spike/py/bro_ir.py --check cpt     # every fixture vs the TS reader's output,
                                              # and validated against the IR
"""

from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, FormatChecker
from lxml import etree

# ---------------------------------------------------------------------------
# JavaScript-compatible number parsing (the reference reader is TypeScript)
# ---------------------------------------------------------------------------

SENTINEL = -999999
_JS_FLOAT_PREFIX = re.compile(r"\s*([+-]?(?:Infinity|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?))")
_JS_INT_PREFIX = re.compile(r"\s*([+-]?\d+)")
_JS_NUMBER = re.compile(r"[+-]?(?:Infinity|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)")


def js_parse_float(s: str) -> float:
    """`Number.parseFloat`: the longest numeric prefix, else NaN."""
    m = _JS_FLOAT_PREFIX.match(s)
    return float(m.group(1).replace("Infinity", "inf")) if m else math.nan


def js_parse_int(s: str) -> float:
    """`Number.parseInt(s, 10)`: the leading integer, else NaN."""
    m = _JS_INT_PREFIX.match(s)
    return int(m.group(1)) if m else math.nan


def js_number(s: str) -> float:
    """`Number(s)`: the whole (trimmed) string as a number; empty is 0."""
    t = s.strip()
    if t == "":
        return 0
    return float(t.replace("Infinity", "inf")) if _JS_NUMBER.fullmatch(t) else math.nan


def is_nan(v: Any) -> bool:
    return isinstance(v, float) and math.isnan(v)


# ---------------------------------------------------------------------------
# Leaf decoders (`bro:decode`)
# ---------------------------------------------------------------------------

_DATE_FORMATS = [
    re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?"),
    re.compile(r"\d{4}-\d{2}-\d{2}"),
    re.compile(r"\d{4}-\d{2}"),
    re.compile(r"\d{4}"),
]


def _missing_number(raw: str | None) -> bool:
    return not raw or raw.strip() == "" or raw == str(SENTINEL) or raw.strip().lower() == "nan"


def parse_float(raw: str | None, warn) -> float | None:
    if _missing_number(raw):
        return None
    n = js_parse_float(raw)
    if is_nan(n):
        warn(f'Failed to parse float value: "{raw}"')
        return None
    return n


def parse_int(raw: str | None, warn) -> int | None:
    if _missing_number(raw):
        return None
    n = js_parse_int(raw)
    if is_nan(n):
        warn(f'Failed to parse integer value: "{raw}"')
        return None
    return n


def parse_boolean(raw: str | None) -> bool | None:
    if not raw:
        return None
    v = raw.strip().lower()
    if v in ("ja", "true", "1"):
        return True
    if v in ("nee", "false", "0"):
        return False
    return None


def parse_date(raw: str | None) -> str | None:
    if not raw or raw.strip() == "":
        return None
    t = raw.strip()
    return t if any(f.fullmatch(t) for f in _DATE_FORMATS) else None


# ---------------------------------------------------------------------------
# CSV cells (`bro:decoder` columns)
# ---------------------------------------------------------------------------


def _cell_num(raw: str):
    t = raw.strip()
    if t == "":
        return None
    n = js_parse_float(t)
    return None if is_nan(n) or n == SENTINEL else n


def _cell_int(raw: str):
    t = raw.strip()
    if t == "":
        return None
    n = js_parse_int(t)
    return None if is_nan(n) or n == SENTINEL else n


CELLS = {
    "number": _cell_num,
    "integer": _cell_int,
    "string": lambda raw: raw.strip() or None,
    "boolean": parse_boolean,
}


def decode_columns(text: str | None, columns: list, row_sep, col_sep: str) -> list[dict]:
    """Split CSV text into rows and cells; parse each named column positionally."""
    if not text or text.strip() == "":
        return []
    required = sum(1 for c in columns if c)
    trimmed = text.strip()
    rows = row_sep.split(trimmed) if isinstance(row_sep, re.Pattern) else trimmed.split(row_sep)
    out = []
    for row in rows:
        if row.strip() == "":
            continue
        cells = row.split(col_sep)
        if len(cells) < required:
            continue
        record = {}
        for i, spec in enumerate(columns):
            if spec is None:
                continue
            cell = cells[i].replace(spec["decimal"], ".") if i < len(cells) and "decimal" in spec else (cells[i] if i < len(cells) else None)
            record[spec["name"]] = CELLS[spec.get("type", "number")](cell) if cell is not None else None
        out.append(record)
    return out


# ---------------------------------------------------------------------------
# The interpreter
# ---------------------------------------------------------------------------

WHITESPACE = re.compile(r"\s+")


def namespace_family(uri: str) -> str:
    return re.sub(r"/\d+(?:\.\d+)?$", "", re.sub(r"^https://", "http://", uri))


class Reader:
    def __init__(self, ir: dict):
        self.ir = ir
        self.latitude_first = set(ir.get("bro:latitudeFirst", []))
        self.defs = ir.get("$defs", {})

    # -- XPath ---------------------------------------------------------------

    def _all(self, node, query: str) -> list:
        return node.xpath(query, namespaces=self.ns)

    def _first(self, node, query: str):
        found = self._all(node, query)
        return found[0] if found else None

    @staticmethod
    def text(node) -> str | None:
        """A node's string value, trimmed; None when empty (an attribute's value)."""
        if node is None:
            return None
        value = str(node) if isinstance(node, str) else node.xpath("string()")
        return value.strip() or None

    def text_at(self, node, query: str) -> str | None:
        return self.text(self._first(node, query))

    # -- entry ---------------------------------------------------------------

    def read(self, xml: bytes) -> dict:
        root = etree.fromstring(xml)
        declared = {namespace_family(u): u for u in root.nsmap.values()}
        self.ns = {
            p: declared.get(namespace_family(u), u) for p, u in self.ir["bro:namespaces"].items()
        }
        start = root.xpath("//*[local-name()='dispatchDocument']/*[1]")
        if not start:
            raise ValueError("Root element not found: dispatchDocument")
        self.warnings: list[str] = []
        value, _ = self.object(start[0], self.ir, root=True)
        return {**value, "warnings": self.warnings}

    # -- producers -----------------------------------------------------------

    def run(self, node, s: dict) -> tuple[Any, bool]:
        """Run one schema node against its enclosing node: (value, found)."""
        if "bro:decoder" in s:
            return self.columns(node, s["bro:decoder"]), True
        at = s.get("bro:at")
        own = self._first(node, at) if at else node
        if own is None:
            return ([] if s.get("type") == "array" else None), False
        if "bro:decode" in s:
            return self.leaf(own, s)
        if s.get("type") == "array":
            return self.array(own, s)
        return self.object(own, s)

    def object(self, node, s: dict, root: bool = False) -> tuple[Any, bool]:
        out = {}
        for key, field in s["properties"].items():
            value, found = self.run(node, field)
            if found:
                out[key] = value
                continue
            presence = field.get("bro:presence", "optional")
            if presence == "required":
                if root:
                    raise ValueError(f"Required field missing or invalid: {key}")
                return None, False
            if presence == "omit":
                continue
            out[key] = value
        return out, True

    def array(self, node, s: dict) -> tuple[list, bool]:
        items = self._all(node, s["bro:each"])
        item = s["items"]
        out = []
        for item_node in items:
            value, found = self.run(item_node, item)
            if not found:
                if "bro:decode" not in item or item["bro:decode"] == "gmlLocation":
                    self.warnings.append(
                        f'Dropped an item from array "{s["bro:each"]}": required data was missing'
                    )
                continue
            out.append(value)
        return out, len(items) > 0

    def leaf(self, node, s: dict) -> tuple[Any, bool]:
        decode = s["bro:decode"]
        warn = self.warnings.append
        if decode == "gmlLocation":
            return self.location(node), True
        raw = self.text(node)
        found = raw is not None
        if decode == "text":
            return raw, found
        if decode == "date":
            if "bro:voidReason" in s:
                # A partial date may give a reason it is unknown instead.
                reason = self.text_at(node, s["bro:voidReason"])
                return ({"voidReason": reason} if reason is not None else parse_date(raw)), True
            return parse_date(raw), found
        if decode == "number":
            return parse_float(raw, warn), found
        if decode == "integer":
            return parse_int(raw, warn), found
        if decode == "boolean":
            return parse_boolean(raw), found
        if decode == "code":
            if raw is None:
                return None, False
            code_space = self.text_at(node, "@codeSpace")
            if code_space is None:
                warn(f'Coded value "{raw}" has no codeSpace attribute')
                return None, True
            return {"code": raw, "codeSpace": code_space}, True
        if decode in ("measure", "quantity"):
            value = parse_float(raw, warn)
            uom = self.text_at(node, "@uom")
            if value is None:
                return None, found
            if decode == "measure":
                if uom is None:
                    warn(f'Measured value "{raw}" has no uom attribute')
                    return None, found
                return {"value": value, "uom": uom}, found
            unit = s["bro:unit"]
            if uom != unit:
                warn(f'Expected unit "{unit}" but found {"none" if uom is None else f"""\"{uom}\""""} for value "{raw}"')
                return None, found
            return value, found
        raise ValueError(f"Unknown decode: {decode}")

    def location(self, node) -> dict | None:
        """GML point → {x, y, epsg}; x is easting/longitude whatever the CRS axis order."""
        srs = self.text_at(node, "./@srsName") or self.text_at(node, ".//gml:Point/@srsName")
        if not srs:
            return None
        m = re.search(r"EPSG::?(\d+)", srs, re.IGNORECASE)
        epsg = f"EPSG:{m.group(1)}" if m else srs
        coords = [js_number(c) for c in WHITESPACE.split(self.text_at(node, ".//gml:pos") or "")]
        if len(coords) < 2 or is_nan(coords[0]) or is_nan(coords[1]):
            return None
        first, second = coords[0], coords[1]
        if epsg in self.latitude_first:
            return {"x": second, "y": first, "epsg": epsg}
        return {"x": first, "y": second, "epsg": epsg}

    def separator(self, node, sep: dict | None):
        if sep is None:
            return None
        if "attr" in sep:
            value = self.text_at(node, sep["attr"])
            if value:
                return value
            if self._all(node, sep["attr"]):
                return WHITESPACE  # a whitespace separator reads back empty
        return sep["default"]

    def columns(self, node, spec: dict) -> list[dict]:
        record = spec["record"]
        declared = self.text_at(node, record["at"])
        if declared is not None and declared != record["name"]:
            self.warnings.append(f'CSV block declares record "{declared}", expected "{record["name"]}"')
        cols = spec["columns"]
        if "flags" in spec:
            # A flag names its column; one that is not `includeWhen` leaves its position out.
            by_name = {c["name"]: c for c in cols}
            flags = spec["flags"]
            cols = [
                by_name.get(etree.QName(flag).localname)
                if (self.text(flag) or "").lower() == flags["includeWhen"]
                else None
                for flag in self._all(node, flags["flags"])
            ]
        row_sep = self.separator(node, spec.get("rowSeparator"))
        col_sep = self.separator(node, spec.get("colSeparator"))
        decimal = self.separator(node, spec.get("decimalSeparator"))
        if isinstance(decimal, str) and decimal != ".":
            cols = [
                {**c, "decimal": decimal} if c and c["type"] in ("number", "integer") else c for c in cols
            ]
        rows = decode_columns(
            self.text_at(node, spec["values"]),
            cols,
            WHITESPACE if row_sep is None else row_sep,
            col_sep if isinstance(col_sep, str) else ",",
        )
        stated = self.text_at(node, spec["count"]) if "count" in spec else None
        if stated is not None and js_number(stated) != len(rows):
            self.warnings.append(f"CSV block states {stated} rows, decoded {len(rows)}")
        if "sortBy" in spec:
            key = spec["sortBy"]
            rows.sort(key=lambda r: r.get(key) or 0)
        return rows


# ---------------------------------------------------------------------------
# --check: every fixture against the TS reader's output (spike/out/<type>/)
# ---------------------------------------------------------------------------

SPIKE = Path(__file__).resolve().parent.parent


# ---------------------------------------------------------------------------
# Reference codes (spike/refcodes/<domain>.json, written by spike/refcodes.ts)
# ---------------------------------------------------------------------------

_codelists: dict[str, dict | None] = {}


def codelist(uri: str) -> dict | None:
    """The BRO codelist with this URN (`urn:bro:gmw:SockMaterial`), or None."""
    if uri not in _codelists:
        f = SPIKE / "refcodes" / (re.sub(r"^urn:bro:", "", uri).replace(":", ".") + ".json")
        _codelists[uri] = json.loads(f.read_text()) if f.exists() else None
    return _codelists[uri]


def describe(coded: dict | None) -> str | None:
    """The official description of a coded value, looked up by its own codeSpace."""
    if not coded:
        return None
    codes = codelist(coded["codeSpace"])
    return next((c["description"] for c in codes["codes"] if c["code"] == coded["code"]), None) if codes else None


def same(a: Any, b: Any, at: str = "") -> str | None:
    """First difference, type-strict (a bool is not a number); 2 == 2.0."""
    if isinstance(a, bool) or isinstance(b, bool):
        return None if a is b else f"{at or '/'}: {a!r} != {b!r}"
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return None if a == b else f"{at or '/'}: {a!r} != {b!r}"
    if isinstance(a, dict) and isinstance(b, dict):
        for k in a.keys() | b.keys():
            if k not in a or k not in b:
                return f"{at}/{k}: only in {'TS' if k in a else 'Python'}"
            d = same(a[k], b[k], f"{at}/{k}")
            if d:
                return d
        return None
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return f"{at or '/'}: {len(a)} items != {len(b)} items"
        for i, (x, y) in enumerate(zip(a, b)):
            d = same(x, y, f"{at}/{i}")
            if d:
                return d
        return None
    return None if a == b else f"{at or '/'}: {a!r} != {b!r}"


def validator(ir: dict) -> Draft202012Validator:
    """A JSON Schema validator for the IR's output; `bro:` keywords are ignored."""
    formats = FormatChecker()
    formats.checks("bro-date")(lambda v: not isinstance(v, str) or parse_date(v) is not None)
    return Draft202012Validator(ir, format_checker=formats)


def check(target: str) -> int:
    ir = json.loads((SPIKE / "ir" / f"{target}.schema.json").read_text())
    reader = Reader(ir)
    schema = validator(ir)
    failures = 0
    for expected_file in sorted((SPIKE / "out" / target).glob("*.json")):
        directory, name = expected_file.stem.split("__", 1)
        xml = SPIKE.parent / "test" / "fixtures" / directory / f"{name}.xml"
        expected = json.loads(expected_file.read_text())
        produced = reader.read(xml.read_bytes())
        diff = same(expected, produced)
        if not diff:
            errors = list(schema.iter_errors({k: v for k, v in produced.items() if k != "warnings"}))
            if errors:
                e = errors[0]
                diff = f"invalid against the IR ({len(errors)} errors): /{'/'.join(map(str, e.absolute_path))} {e.message[:100]}"
        print(f"{'FAIL' if diff else 'same'}  {expected_file.stem}" + (f"\n      {diff}" if diff else ""))
        failures += bool(diff)
    return failures


if __name__ == "__main__":
    if sys.argv[1] == "--check":
        sys.exit(1 if sum(check(t) for t in sys.argv[2:]) else 0)
    reader = Reader(json.loads(Path(sys.argv[1]).read_text()))
    json.dump(reader.read(Path(sys.argv[2]).read_bytes()), sys.stdout, indent=2)
