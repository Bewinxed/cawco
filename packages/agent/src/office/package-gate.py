# What a calculated workbook changed besides what calculating may change
# (tsk-587 D12): paper-xlsx's `diff_package` names every part that differs
# between the workbook as it was and as calculated; each changed part is
# compared again with what calculating may change taken out of both sides,
# by paper-xlsx's own `xml_semantic_diff`. What calculating may change:
#
# - a formula cell's cached value, its `<v>`, and its type, the `t` on its `<c>`;
# - a chart's caches of the cells it draws (`numCache`, `strCache`, `multiLvlStrCache`);
# - the workbook's `calcPr`;
# - `xl/calcChain.xml`, with its relationship and its content-type override.
#
# Taken out before comparing, never filtered from diff_package's detail,
# which stops at `max_detail` lines a part (the D12 checks' report, check 4).
#
# Run as `python -I -c <this> <before> <after>` in CawCo's Office tools
# environment (agent office/package-gate.ts). Prints one JSON object:
# {"clean": bool, "changes": [{"part": str, "detail": [str]}]}.

import json
import sys
import zipfile
from xml.etree import ElementTree as ET

from openpyxl.package.diff import diff_package, xml_semantic_diff

CALC_CHAIN = "xl/calcChain.xml"
CACHES = {"numCache", "strCache", "multiLvlStrCache"}
DETAIL = 5


def local(tag):
    return tag.rsplit("}", 1)[-1]


def strip_cells(root):
    for cell in root.iter():
        if local(cell.tag) != "c":
            continue
        if not any(local(child.tag) == "f" for child in cell):
            continue
        cell.attrib.pop("t", None)
        for child in [c for c in cell if local(c.tag) == "v"]:
            cell.remove(child)


def strip_named(root, names):
    for parent in root.iter():
        for child in [c for c in parent if local(c.tag) in names]:
            parent.remove(child)


def strip_where(root, name, keep):
    for parent in root.iter():
        for child in [c for c in parent if local(c.tag) == name and not keep(c)]:
            parent.remove(child)


def stripped(part, payload):
    """`payload` with what calculating may change in `part` taken out."""
    if b"<!DOCTYPE" in payload:
        raise ValueError("a part with a DTD is never compared")
    root = ET.fromstring(payload)
    if part.startswith("xl/worksheets/"):
        strip_cells(root)
    elif part.startswith("xl/charts/"):
        strip_named(root, CACHES)
    elif part == "xl/workbook.xml":
        strip_named(root, {"calcPr"})
    elif part == "[Content_Types].xml":
        strip_where(
            root,
            "Override",
            lambda el: el.attrib.get("PartName") != "/" + CALC_CHAIN,
        )
    elif part == "xl/_rels/workbook.xml.rels":
        strip_where(
            root,
            "Relationship",
            lambda el: not el.attrib.get("Type", "").endswith("/calcChain"),
        )
    return ET.tostring(root)


def main(before, after):
    diff = diff_package(before, after, max_detail=1)
    changes = []
    for part in diff.added + diff.removed:
        if part != CALC_CHAIN:
            changes.append({"part": part, "detail": ["added" if part in diff.added else "removed"]})
    if diff.changed:
        with zipfile.ZipFile(before) as za, zipfile.ZipFile(after) as zb:
            for change in diff.changed:
                if change.part == CALC_CHAIN:
                    continue
                if change.kind != "xml":
                    changes.append({"part": change.part, "detail": ["binary part changed"]})
                    continue
                try:
                    detail = xml_semantic_diff(
                        stripped(change.part, za.read(change.part)),
                        stripped(change.part, zb.read(change.part)),
                        max_diffs=DETAIL,
                    )
                except (ET.ParseError, ValueError) as error:
                    detail = ["not compared: {0}".format(error)]
                if detail:
                    changes.append({"part": change.part, "detail": [str(line)[:300] for line in detail]})
    print(json.dumps({"clean": not changes, "changes": changes}))


main(sys.argv[1], sys.argv[2])
