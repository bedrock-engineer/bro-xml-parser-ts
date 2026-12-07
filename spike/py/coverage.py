# /// script
# requires-python = ">=3.11"
# dependencies = ["lxml>=5", "jsonschema>=4.23"]
# ///
"""
What does the IR leave unread? Reads every fixture with the IR reader while
recording each element text and attribute it reads, then lists every text and
attribute in the documents that was never read, grouped by element path.

    uv run spike/py/coverage.py cpt bhrgt bhrg gmw gld
"""

from __future__ import annotations

import collections
import json
import sys
from pathlib import Path

from lxml import etree

sys.path.insert(0, str(Path(__file__).parent))
from bro_ir import SPIKE, Reader  # noqa: E402

FIXTURE_DIRS = {
    "cpt": ["cpt"],
    "bhrgt": ["bhr-gt", "BHR-GT-BMA"],
    "bhrg": ["bhr-g"],
    "gmw": ["gmw"],
    "gld": ["gld"],
}


class TrackingReader(Reader):
    """The IR reader, recording every element whose text and attribute whose value it reads."""

    def __init__(self, ir: dict):
        super().__init__(ir)
        self.read_elements: set = set()
        self.read_attributes: set = set()

    def text(self, node):  # type: ignore[override]
        if node is not None:
            if isinstance(node, str):
                parent = getattr(node, "getparent", lambda: None)()
                if parent is not None and getattr(node, "is_attribute", False):
                    self.read_attributes.add((parent, node.attrname))
            else:
                # The string value covers every descendant's text.
                self.read_elements.update(node.iter())
        return Reader.text(node)


def local(tag: str) -> str:
    return etree.QName(tag).localname if isinstance(tag, str) else "?"


def prefixed(qname: str, nsmap: dict) -> str:
    q = etree.QName(qname)
    prefix = next((p for p, u in nsmap.items() if u == q.namespace), None)
    return f"{prefix}:{q.localname}" if prefix else q.localname


def path_of(el, start) -> str:
    parts = []
    while el is not None and el is not start:
        parts.append(local(el.tag))
        el = el.getparent()
    return "/".join(reversed(parts))


def main() -> None:
    for target in sys.argv[1:]:
        ir = json.loads((SPIKE / "ir" / f"{target}.schema.json").read_text())
        missed: dict[str, list] = collections.defaultdict(lambda: [0, None])
        files = [p for d in FIXTURE_DIRS[target] for p in sorted((SPIKE.parent / "test" / "fixtures" / d).glob("*.xml"))]
        for f in files:
            reader = TrackingReader(ir)
            root = etree.fromstring(f.read_bytes())
            _read_tree(reader, root)
            start = root.xpath("//*[local-name()='dispatchDocument']/*[1]")[0]
            for el in start.iter():
                if not isinstance(el.tag, str):
                    continue
                path = path_of(el, start.getparent())
                if (el.text or "").strip() and el not in reader.read_elements:
                    m = missed[f"{path}  (text)"]
                    m[0] += 1
                    m[1] = m[1] or el.text.strip()[:50]
                for name, value in el.attrib.items():
                    if (el, name) not in reader.read_attributes:
                        m = missed[f"{path}/@{prefixed(name, el.nsmap)}"]
                        m[0] += 1
                        m[1] = m[1] or value[:50]
        print(f"== {target}: {len(missed)} unread paths across {len(files)} documents")
        for key, (count, example) in sorted(missed.items()):
            print(f"  {count:5}×  {key}  e.g. {example!r}")


def _read_tree(reader: Reader, root) -> None:
    """Reader.read, on an already parsed tree (so node identity matches)."""
    from bro_ir import namespace_family

    declared = {namespace_family(u): u for u in root.nsmap.values()}
    reader.ns = {p: declared.get(namespace_family(u), u) for p, u in reader.ir["bro:namespaces"].items()}
    start = root.xpath("//*[local-name()='dispatchDocument']/*[1]")[0]
    reader.warnings = []
    reader.object(start, reader.ir, root=True)


if __name__ == "__main__":
    main()
