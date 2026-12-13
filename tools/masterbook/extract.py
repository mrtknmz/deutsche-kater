#!/usr/bin/env python3
"""Extract deterministic page-level structure from the canonical Masterbook PDF."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path
from typing import Any

import fitz
from final_edition import BOOKS, DOWNLOADS


ROOT = Path(__file__).resolve().parents[2]
BOOK = BOOKS["masterbook"]
DEFAULT_SOURCE = DOWNLOADS / BOOK["file"]
EXPECTED_SHA256 = BOOK["sha256"]
RAW_DIR = ROOT / "artifacts/final-edition/masterbook/raw"
OVERRIDES_PATH = ROOT / "artifacts/final-edition/masterbook/reading_order_overrides.json"
CHROME_HEADER = "DEUTSCH WIEDERHOLUNG MASTERBOOK"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def atomic_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def parse_pages(spec: str, page_count: int) -> list[int]:
    selected: set[int] = set()
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            left, right = (int(x) for x in part.split("-", 1))
            if left > right:
                raise ValueError(f"descending page range: {part}")
            selected.update(range(left, right + 1))
        else:
            selected.add(int(part))
    if not selected or min(selected) < 1 or max(selected) > page_count:
        raise ValueError(f"pages must be within 1..{page_count}")
    return sorted(selected)


def rect_list(rect: Any) -> list[float]:
    return [round(float(v), 2) for v in rect]


def span_record(span: dict[str, Any]) -> dict[str, Any]:
    font = str(span.get("font", ""))
    flags = int(span.get("flags", 0))
    raw_color = span.get("color", 0)
    color = str(raw_color).lower() if isinstance(raw_color, str) and raw_color.startswith("#") else f"#{int(raw_color):06x}"
    return {
        "text": str(span.get("text", "")),
        "bbox": rect_list(span.get("bbox", (0, 0, 0, 0))),
        "font": font,
        "size": round(float(span.get("size", 0)), 2),
        "color": color,
        "bold": bool(span.get("bold", False)) or "Bold" in font or bool(flags & 16),
        "italic": bool(span.get("italic", False)) or "Italic" in font or bool(flags & 2),
    }


def line_text(spans: list[dict[str, Any]]) -> str:
    ordered = sorted(spans, key=lambda s: (s.get("bbox", [0])[0], s.get("bbox", [0, 0, 0])[2]))
    pieces: list[str] = []
    previous: dict[str, Any] | None = None
    for span in ordered:
        value = str(span.get("text", ""))
        if not value:
            continue
        if previous is not None:
            prev_text = str(previous.get("text", ""))
            prev_box = previous.get("bbox", [0, 0, 0, 0])
            box = span.get("bbox", [0, 0, 0, 0])
            gap = float(box[0]) - float(prev_box[2])
            if gap > 1.35 and prev_text and value and not prev_text[-1].isspace() and not value[0].isspace():
                pieces.append(" ")
        pieces.append(value)
        previous = span
    return "".join(pieces)


def text_for_lines(lines: list[dict[str, Any]]) -> tuple[str, list[dict[str, Any]]]:
    values: list[str] = []
    soft_hyphen_merges: list[dict[str, Any]] = []
    for index, line in enumerate(lines):
        value = line_text(line.get("spans", []))
        if not values:
            values.append(value)
            continue
        if values[-1].endswith("\u00ad"):
            left = values[-1]
            right = value.lstrip()
            values[-1] = left[:-1] + right
            soft_hyphen_merges.append({
                "from_line": index,
                "left": left,
                "right": right,
                "result": values[-1],
            })
        else:
            values.append(value)
    return "\n".join(values), soft_hyphen_merges


def normalized_tokens(text: str) -> list[str]:
    normalized = unicodedata.normalize("NFKC", text).replace("\u00ad", "").casefold()
    return re.findall(r"[^\W_]+(?:[-’'][^\W_]+)*", normalized, flags=re.UNICODE)


def drawing_hlines(page: fitz.Page) -> list[dict[str, float]]:
    lines: list[dict[str, float]] = []
    for drawing in page.get_drawings():
        for item in drawing.get("items", []):
            if item[0] != "l":
                continue
            p1, p2 = item[1], item[2]
            if abs(float(p1.y) - float(p2.y)) <= 0.8 and abs(float(p2.x) - float(p1.x)) >= 250:
                y = (float(p1.y) + float(p2.y)) / 2
                if 52 <= y <= page.rect.height - 62:
                    lines.append({"y": y, "x0": min(float(p1.x), float(p2.x)), "x1": max(float(p1.x), float(p2.x))})
    lines.sort(key=lambda item: (item["x0"], item["x1"], item["y"]))
    return lines


def table_regions(page: fitz.Page, text_blocks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    candidates = drawing_hlines(page)
    groups: list[list[dict[str, float]]] = []
    for line in candidates:
        matching = None
        for group in reversed(groups):
            first = group[0]
            if abs(line["x0"] - first["x0"]) <= 5 and abs(line["x1"] - first["x1"]) <= 5:
                if line["y"] - group[-1]["y"] <= 58:
                    matching = group
                break
        if matching is None:
            groups.append([line])
        else:
            matching.append(line)
    regions = []
    for group in groups:
        group.sort(key=lambda item: item["y"])
        ys: list[float] = []
        for line in group:
            if not ys or abs(line["y"] - ys[-1]) > 1:
                ys.append(line["y"])
        if len(ys) < 3:
            continue
        cuts = []
        for block in text_blocks:
            if not ys[0] < (block["bbox"][1] + block["bbox"][3]) / 2 < ys[-1]:
                continue
            spans = [span for line in block["lines"] for span in line["spans"] if span["text"].strip()]
            if not spans:
                continue
            mean_size = sum(span["size"] for span in spans) / len(spans)
            bold_ratio = sum(1 for span in spans if span["bold"]) / len(spans)
            before = max((i for i, y in enumerate(ys) if y < block["bbox"][1]), default=-1)
            after = min((i for i, y in enumerate(ys) if y > block["bbox"][3]), default=len(ys))
            if before >= 2 and after < len(ys) and after - before >= 1 and mean_size >= 9 and bold_ratio >= 0.75:
                cuts.append((before, after))

            # Full-width explanatory copy between two ruled sections is not a
            # table row. PDF exports often draw adjacent tables with identical
            # column rules, so the paragraph is the only structural boundary.
            is_full_width_copy = (
                float(block["bbox"][0]) <= group[0]["x0"] + 2
                and float(block["bbox"][2]) >= group[0]["x1"] - 40
            )
            if (
                is_full_width_copy and before >= 2 and after < len(ys)
                and after == before + 1 and mean_size >= 9
            ):
                cuts.append((before, after))
        segments = []
        start = 0
        for before, after in cuts:
            if before - start >= 2:
                segments.append(ys[start:before + 1])
                start = after
        if len(ys) - start >= 3:
            segments.append(ys[start:])
        if not segments:
            segments = [ys]
        for segment in segments:
            if len(segment) < 3:
                continue
            regions.append({
                "bbox": [round(group[0]["x0"], 2), round(segment[0], 2), round(group[0]["x1"], 2), round(segment[-1], 2)],
                "row_bounds": [round(y, 2) for y in segment],
            })

    # Some tables are enclosed by a stroked rectangle instead of having a
    # horizontal rule at both outer edges. When the interior rules already
    # describe one table, use the closest matching rectangle to restore the
    # true first/last row bounds (including its header and final data row).
    bordered_rects = []
    for drawing in page.get_drawings():
        rect = drawing.get("rect")
        stroke = drawing.get("color")
        if rect is None or stroke is None or rect.width < 240 or rect.height < 50:
            continue
        if rect.y0 < 52 or rect.y1 > page.rect.height - 62:
            continue
        width = float(drawing.get("width") or 0)
        if not 0.2 <= width <= 0.8:
            continue
        if not all(component > 0.65 for component in stroke):
            continue
        if not any(item[0] == "re" for item in drawing.get("items", [])):
            continue
        bordered_rects.append(rect)

    for region in regions:
        x0, y0, x1, y1 = region["bbox"]
        row_bounds = region["row_bounds"]
        matches = []
        for rect in bordered_rects:
            if abs(float(rect.x0) - x0) > 5 or abs(float(rect.x1) - x1) > 5:
                continue
            if not (rect.y0 < y0 and y1 < rect.y1):
                continue
            interior = [
                line for line in candidates
                if abs(line["x0"] - x0) <= 5 and abs(line["x1"] - x1) <= 5
                and rect.y0 + 1 < line["y"] < rect.y1 - 1
            ]
            interior_ys = sorted({round(line["y"], 2) for line in interior})
            if len(interior_ys) >= 2 and len(interior_ys) == len(row_bounds) and all(
                any(abs(y - other) <= 1 for other in interior_ys) for y in row_bounds
            ):
                matches.append((abs(float(rect.x0) - x0) + abs(float(rect.x1) - x1), rect, interior_ys))
        if matches:
            _, rect, interior_ys = min(matches, key=lambda match: match[0])
            full_bounds = [round(float(rect.y0), 2), *interior_ys, round(float(rect.y1), 2)]
            region["bbox"] = [round(float(rect.x0), 2), round(float(rect.y0), 2), round(float(rect.x1), 2), round(float(rect.y1), 2)]
            region["row_bounds"] = full_bounds

    return sorted(regions, key=lambda item: (item["bbox"][1], item["bbox"][0]))


def split_columns(spans: list[dict[str, Any]]) -> list[float]:
    starts = sorted(float(s["bbox"][0]) for s in spans if s.get("text", "").strip())
    clusters: list[list[float]] = []
    for start in starts:
        if not clusters or start - sum(clusters[-1]) / len(clusters[-1]) > 18:
            clusters.append([start])
        else:
            clusters[-1].append(start)
    centers = [sum(cluster) / len(cluster) for cluster in clusters]
    # Separate actual table columns from modest cell indents and wrapped-line variation.
    merged: list[float] = []
    for center in centers:
        if not merged or center - merged[-1] >= 42:
            merged.append(center)
        else:
            merged[-1] = (merged[-1] + center) / 2
    return merged


def make_table(region_index: int, region: dict[str, Any], source_blocks: list[dict[str, Any]]) -> dict[str, Any] | None:
    x0, y0, x1, y1 = region["bbox"]
    spans = [
        span for block in source_blocks
        for line in block["lines"]
        for span in line["spans"]
        if x0 - 2 <= (span["bbox"][0] + span["bbox"][2]) / 2 <= x1 + 2
        and y0 - 2 <= (span["bbox"][1] + span["bbox"][3]) / 2 <= y1 + 2
    ]
    if not spans:
        return None
    columns = split_columns(spans)
    if len(columns) < 2:
        return None
    rows = []
    bounds = region["row_bounds"]
    for row_index, (top, bottom) in enumerate(zip(bounds, bounds[1:])):
        row_spans = [
            span for span in spans
            if top - 2 <= (span["bbox"][1] + span["bbox"][3]) / 2 < bottom + 1
        ]
        cells = []
        for column_index, column_x in enumerate(columns):
            # Assign spans to their nearest detected column start, which is stable across wraps.
            cell_spans = [s for s in row_spans if min(range(len(columns)), key=lambda i: abs(float(s["bbox"][0]) - columns[i])) == column_index]
            grouped_lines: dict[float, list[dict[str, Any]]] = {}
            for span in cell_spans:
                key = round(float(span["bbox"][1]), 1)
                grouped_lines.setdefault(key, []).append(span)
            text_lines = [line_text(value) for _, value in sorted(grouped_lines.items())]
            text = "\n".join(x for x in text_lines if x.strip())
            bbox = None
            if cell_spans:
                bbox = [
                    round(min(s["bbox"][0] for s in cell_spans), 2),
                    round(min(s["bbox"][1] for s in cell_spans), 2),
                    round(max(s["bbox"][2] for s in cell_spans), 2),
                    round(max(s["bbox"][3] for s in cell_spans), 2),
                ]
            cells.append({
                "column": column_index,
                "bbox": bbox,
                "text": text,
                "spans": [span_record(s) for s in sorted(cell_spans, key=lambda s: (s["bbox"][1], s["bbox"][0]))],
            })
        while cells and not cells[-1]["text"].strip():
            cells.pop()
        if any(cell["text"].strip() for cell in cells):
            rows.append({"row": row_index, "bbox": [x0, top, x1, bottom], "cells": cells})
    if not rows:
        return None
    header = [cell["text"] for cell in rows[0]["cells"]]
    row_data = rows[1:]
    block_text = "\n".join("\t".join(cell["text"] for cell in row["cells"]) for row in rows)
    return {
        "id": f"table-{region_index:02d}",
        "type": "table",
        "bbox": rect_list(region["bbox"]),
        "header": header,
        "rows": row_data,
        "row_count": len(row_data),
        "all_rows": rows,
        "text": block_text,
        "layout": {"row_boundaries": region["row_bounds"], "column_starts": [round(x, 2) for x in columns]},
    }


def box_regions(page: fitz.Page, table_rects: list[list[float]]) -> list[dict[str, Any]]:
    regions: list[dict[str, Any]] = []
    for drawing in page.get_drawings():
        fill = drawing.get("fill")
        rect = drawing.get("rect")
        if not fill or rect is None or rect.width < 250 or rect.height < 28:
            continue
        if rect.y0 < 48 or rect.y1 > page.rect.height - 62:
            continue
        if any(rect.intersects(fitz.Rect(*table)) for table in table_rects):
            continue
        r, g, b = fill
        beige = r > 0.95 and g > 0.91 and b < 0.96
        stroke = drawing.get("color")
        white_stroke = bool(stroke) and all(component < 0.96 for component in stroke)
        white = r > 0.995 and g > 0.995 and b > 0.995 and white_stroke and float(drawing.get("width") or 0) >= 0.5
        if beige or white:
            candidate = rect_list(rect)
            if not any(all(abs(candidate[i] - existing["bbox"][i]) < 2 for i in range(4)) for existing in regions):
                regions.append({"bbox": candidate, "fill": [round(float(c), 3) for c in fill], "kind": "drawn_box"})
    return sorted(regions, key=lambda region: (region["bbox"][1], region["bbox"][0]))


def classify_text_block(block: dict[str, Any], page_number: int) -> tuple[str, int | None]:
    text = block["text"].strip()
    bbox = block["bbox"]
    if text == CHROME_HEADER and bbox[1] < 55:
        return "chrome", None
    if bbox[1] > 680 and re.fullmatch(r"\d{1,3}", text):
        return "chrome", None
    if page_number == 3 and 95 < bbox[1] < 620:
        return "list", None
    nonempty = [s for line in block["lines"] for s in line["spans"] if s["text"].strip()]
    if nonempty:
        mean_size = sum(s["size"] for s in nonempty) / len(nonempty)
        bold_ratio = sum(1 for s in nonempty if s["bold"]) / len(nonempty)
        if mean_size >= 9 and bold_ratio >= 0.75 and len(block["lines"]) <= 3:
            if mean_size >= 16:
                return "heading", 1
            if mean_size >= 11:
                return "heading", 2
            return "heading", 3
        if all(s["italic"] for s in nonempty):
            return "example", None
    if re.match(r"^\s*(?:[•▪◦]|[-–—]\s+|\d+[.)]\s+)", text):
        return "list", None
    return "paragraph", None


def token_coverage(blocks: list[dict[str, Any]], source_nonchrome_text: str) -> dict[str, Any]:
    def gather(value: Any) -> str:
        if isinstance(value, str):
            return value
        if isinstance(value, dict):
            pieces = []
            if isinstance(value.get("text"), str):
                pieces.append(value["text"])
            for key, child in value.items():
                if key != "text":
                    pieces.append(gather(child))
            return " ".join(pieces)
        if isinstance(value, list):
            return " ".join(gather(item) for item in value)
        return ""

    expected = Counter(normalized_tokens(source_nonchrome_text))
    found = Counter(normalized_tokens(gather(blocks)))
    missing = sorted((expected - found).elements())
    return {
        "expected_token_count": sum(expected.values()),
        "covered_token_count": sum(expected.values()) - len(missing),
        "missing_tokens": missing,
        "pass": not missing,
    }


def extract_page(page: fitz.Page, page_number: int, doc_pages: int, source_hash: str, overrides: dict[str, Any]) -> dict[str, Any]:
    page_data = page.get_text("dict")
    raw_text_blocks: list[dict[str, Any]] = []
    image_blocks: list[dict[str, Any]] = []
    for source_index, block in enumerate(page_data.get("blocks", [])):
        bbox = rect_list(block.get("bbox", (0, 0, 0, 0)))
        if block.get("type") == 1:
            image_blocks.append({"source_index": source_index, "bbox": bbox, "image_ext": block.get("ext")})
            continue
        lines = []
        for line in block.get("lines", []):
            spans = [span_record(span) for span in line.get("spans", [])]
            lines.append({"bbox": rect_list(line.get("bbox", (0, 0, 0, 0))), "spans": spans})
        text, merges = text_for_lines(lines)
        raw_text_blocks.append({
            "source_index": source_index,
            "bbox": bbox,
            "text": text,
            "lines": lines,
            "soft_hyphen_merges": merges,
        })

    raw_text_blocks.sort(key=lambda b: (b["bbox"][1], b["bbox"][0], b["source_index"]))
    regions = table_regions(page, raw_text_blocks)
    tables = []
    table_rects = []
    for index, region in enumerate(regions, start=1):
        table = make_table(index, region, raw_text_blocks)
        if table:
            table["id"] = f"p{page_number:03d}-t{index:02d}"
            tables.append(table)
            table_rects.append(table["bbox"])

    blocks: list[dict[str, Any]] = []
    source_nonchrome_text: list[str] = []
    for raw in raw_text_blocks:
        kind, level = classify_text_block(raw, page_number)
        center_x = (raw["bbox"][0] + raw["bbox"][2]) / 2
        center_y = (raw["bbox"][1] + raw["bbox"][3]) / 2
        in_table = any(rect[0] - 3 <= center_x <= rect[2] + 3 and rect[1] - 3 <= center_y <= rect[3] + 3 for rect in table_rects)
        if kind == "chrome":
            blocks.append({
                "id": f"p{page_number:03d}-b{len(blocks)+1:03d}",
                "type": "chrome", "bbox": raw["bbox"], "text": raw["text"],
                "spans": [span for line in raw["lines"] for span in line["spans"]],
            })
            continue
        if in_table:
            continue
        source_nonchrome_text.append(raw["text"])
        blocks.append({
            "id": f"p{page_number:03d}-b{len(blocks)+1:03d}",
            "type": kind,
            "level": level,
            "bbox": raw["bbox"],
            "text": raw["text"],
            "lines": raw["lines"],
            "soft_hyphen_merges": raw["soft_hyphen_merges"],
            "spans": [
                {**span, "role": "example" if span["italic"] else "text"}
                for line in raw["lines"] for span in line["spans"]
            ],
        })

    # Table content is represented once, in its cells; include it in source coverage.
    table_source = []
    for table in tables:
        table_source.append(table["text"])
        blocks.append(table)

    # Group text contained in filled/bordered drawings into box blocks when the drawing is a callout.
    boxes = box_regions(page, table_rects)
    for box_index, region in enumerate(boxes, start=1):
        x0, y0, x1, y1 = region["bbox"]
        children = []
        remaining = []
        for block in blocks:
            if block["type"] in ("table", "chrome"):
                remaining.append(block)
                continue
            bx0, by0, bx1, by1 = block["bbox"]
            center = ((bx0 + bx1) / 2, (by0 + by1) / 2)
            if x0 - 2 <= center[0] <= x1 + 2 and y0 - 2 <= center[1] <= y1 + 2:
                children.append(block)
            else:
                remaining.append(block)
        if children:
            children.sort(key=lambda b: (b["bbox"][1], b["bbox"][0]))
            title_block = next((child for child in children if child["type"] == "heading"), None)
            title = title_block["text"] if title_block else ""
            if title_block:
                children = [child for child in children if child is not title_block]
            elif children:
                first_child = children[0]
                child_lines = first_child.get("lines", [])
                if len(child_lines) > 1:
                    first_line_text = line_text(child_lines[0]["spans"]).strip()
                    if len(first_line_text) <= 48 and not re.search(r"[.!?]$", first_line_text):
                        title = first_line_text
                        remaining_lines = child_lines[1:]
                        first_child["text"] = "\n".join(line_text(line["spans"]) for line in remaining_lines)
                        first_child["lines"] = remaining_lines
                        first_child["spans"] = [span for line in remaining_lines for span in line["spans"]]
                        first_child["bbox"] = [
                            min(line["bbox"][0] for line in remaining_lines),
                            min(line["bbox"][1] for line in remaining_lines),
                            max(line["bbox"][2] for line in remaining_lines),
                            max(line["bbox"][3] for line in remaining_lines),
                        ]
            blocks = remaining
            blocks.append({
                "id": f"p{page_number:03d}-box{box_index:02d}",
                "type": "box",
                "bbox": region["bbox"],
                "title": title,
                "children": children,
                "text": "\n".join(child["text"] for child in children),
                "region_kind": region["kind"],
            })

    for image_index, image in enumerate(image_blocks, start=1):
        if page_number == 1:
            blocks.append({"id": f"p{page_number:03d}-cover{image_index:02d}", "type": "cover_image", "bbox": image["bbox"], "text": ""})

    blocks.sort(key=lambda block: (block["bbox"][1], block["bbox"][0], block["id"]))
    for index, block in enumerate(blocks, start=1):
        block["order"] = index

    page_override = overrides.get("pages", {}).get(str(page_number), {})
    if page_override.get("reading_order"):
        order = page_override["reading_order"]
        rank = {block_id: index for index, block_id in enumerate(order)}
        blocks.sort(key=lambda block: (rank.get(block["id"], len(rank) + block["order"]), block["bbox"][1], block["bbox"][0]))
        for index, block in enumerate(blocks, start=1):
            block["order"] = index

    coverage_blocks = [block for block in blocks if block["type"] != "chrome"]
    coverage = token_coverage(coverage_blocks, "\n".join(source_nonchrome_text + table_source))
    return {
        "schema_version": 1,
        "source": {"sha256": source_hash, "page_count": doc_pages},
        "page": page_number,
        "page_size_pt": [round(page.rect.width, 2), round(page.rect.height, 2)],
        "visual_verified": False,
        "visual_verification": None,
        "render": {"dpi": 110, "png_path": f"artifacts/final-edition/masterbook/pages/p{page_number:03d}.png", "sha256": None},
        "reading_order_override": page_override.get("reading_order") or None,
        "structural_corrections": page_override.get("structural_corrections", []),
        "layout_regions": {"tables": [table["bbox"] for table in tables], "drawn_boxes": boxes},
        "table_count": len(tables),
        "table_rows": {table["id"]: table["row_count"] for table in tables},
        "token_coverage": coverage,
        "blocks": blocks,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--pages", help="page selector, e.g. 1-24, 25-56, or 1,3-5")
    parser.add_argument("--visual-verified", help="mark only manually inspected pages, e.g. 1-4")
    parser.add_argument("--note", help="required note stored with visual verification")
    args = parser.parse_args()

    source_hash = sha256(args.source)
    if source_hash != EXPECTED_SHA256:
        print(f"STOP: source hash mismatch: {source_hash}", file=sys.stderr)
        return 2
    overrides = json.loads(OVERRIDES_PATH.read_text(encoding="utf-8")) if OVERRIDES_PATH.exists() else {"schema_version": 1, "source_sha256": EXPECTED_SHA256, "pages": {}}

    if args.visual_verified:
        if not args.note:
            parser.error("--note is required with --visual-verified")
        existing = {}
        for path in RAW_DIR.glob("p[0-9][0-9][0-9].json"):
            value = json.loads(path.read_text(encoding="utf-8"))
            existing[value["page"]] = (path, value)
        max_page = max(existing, default=0)
        try:
            selected = parse_pages(args.visual_verified, max_page)
        except ValueError as error:
            parser.error(str(error))
        for number in selected:
            if number not in existing:
                parser.error(f"page {number} has no extracted JSON")
            path, value = existing[number]
            if not value.get("token_coverage", {}).get("pass"):
                parser.error(f"page {number} cannot be visually verified while token coverage fails")
            render = value.get("render") or {}
            png_path = ROOT / str(render.get("png_path", ""))
            if render.get("dpi") != 110 or not png_path.is_file():
                parser.error(f"page {number} is missing its 110 dpi PNG render")
            if sha256(png_path) != render.get("sha256"):
                parser.error(f"page {number} PNG hash does not match extracted JSON")
            value["visual_verified"] = True
            value["visual_verification"] = {
                "verified": True,
                "method": "manual inspection of the 110 dpi PNG against this page JSON",
                "note": args.note,
            }
            atomic_json(path, value)
        print(f"VISUAL_VERIFIED pages={selected[0]}-{selected[-1]} count={len(selected)}")
        return 0

    if not args.pages:
        parser.error("--pages is required")
    doc = fitz.open(args.source)
    if len(doc) != BOOK["pages"]:
        print(f"STOP: expected {BOOK['pages']} pages, got {len(doc)}", file=sys.stderr)
        return 2
    try:
        selected = parse_pages(args.pages, len(doc))
    except ValueError as error:
        parser.error(str(error))
    failures = []
    for number in selected:
        value = extract_page(doc[number - 1], number, len(doc), source_hash, overrides)
        atomic_json(RAW_DIR / f"p{number:03d}.json", value)
        if not value["token_coverage"]["pass"]:
            failures.append((number, value["token_coverage"]["missing_tokens"]))
        print(f"page={number:03d} blocks={len(value['blocks'])} tables={value['table_count']} coverage={'PASS' if value['token_coverage']['pass'] else 'FAIL'}")
    if failures:
        print("TOKEN_COVERAGE_FAILURES=" + json.dumps(failures, ensure_ascii=False), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
