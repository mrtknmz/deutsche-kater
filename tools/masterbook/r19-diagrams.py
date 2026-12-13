#!/usr/bin/env python3
"""Read final diagram literals without executing the PDF builder."""
import ast
import json
import sys
from pathlib import Path

root = Path(sys.argv[1]).resolve()
tree = ast.parse((root / "build_r19.py").read_text())
definitions = None
for cls in tree.body:
    if not isinstance(cls, ast.ClassDef) or cls.name != "TeachingDiagram":
        continue
    for function in cls.body:
        if not isinstance(function, ast.FunctionDef) or function.name != "draw":
            continue
        for statement in function.body:
            if isinstance(statement, ast.Assign) and any(
                isinstance(target, ast.Name) and target.id == "diagrams"
                for target in statement.targets
            ):
                definitions = ast.literal_eval(statement.value)
if not definitions:
    raise ValueError("Final diagram definitions were not found")
rendered = json.loads((root / "diagram_positions.json").read_text())
result = []
for record in rendered:
    title, boxes, caption = definitions[record["kind"]]
    if title != record["title"] or caption != record["caption"]:
        raise ValueError("Rendered diagram differs from its final definition")
    result.append({
        "kind": record["kind"], "anchor": record["anchor"],
        "title": title, "caption": caption,
        "labels": record["expected_labels"],
        "boxes": [{"label": label, "value": value} for label, value in boxes],
        "pdf_page": record["page"],
    })
if len(result) != 6 or len({item["kind"] for item in result}) != 6:
    raise ValueError("The final six distinct diagrams are required")
print(json.dumps(result, ensure_ascii=False))
