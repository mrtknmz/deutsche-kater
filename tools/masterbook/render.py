#!/usr/bin/env python3
"""Render canonical Masterbook pages as deterministic 110 dpi PNGs."""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Any

import fitz
from final_edition import BOOKS, DOWNLOADS


ROOT = Path(__file__).resolve().parents[2]
BOOK = BOOKS["masterbook"]
DEFAULT_SOURCE = DOWNLOADS / BOOK["file"]
EXPECTED_SHA256 = BOOK["sha256"]
PNG_DIR = ROOT / "artifacts/final-edition/masterbook/pages"
RAW_DIR = ROOT / "artifacts/final-edition/masterbook/raw"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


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


def atomic_json(path: Path, value: Any) -> None:
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--pages", required=True, help="page selector, e.g. 1-24")
    args = parser.parse_args()

    source_hash = sha256(args.source)
    if source_hash != EXPECTED_SHA256:
        print(f"STOP: source hash mismatch: {source_hash}", file=sys.stderr)
        return 2
    doc = fitz.open(args.source)
    if len(doc) != BOOK["pages"]:
        print(f"STOP: expected {BOOK['pages']} pages, got {len(doc)}", file=sys.stderr)
        return 2
    try:
        selected = parse_pages(args.pages, len(doc))
    except ValueError as error:
        parser.error(str(error))

    scale = 110 / 72
    PNG_DIR.mkdir(parents=True, exist_ok=True)
    failures = []
    for number in selected:
        output = PNG_DIR / f"p{number:03d}.png"
        temporary = PNG_DIR / f".p{number:03d}.{__import__('os').getpid()}.tmp.png"
        pixmap = doc[number - 1].get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False, colorspace=fitz.csRGB)
        pixmap.save(temporary)
        temporary.replace(output)
        image_hash = sha256(output)
        raw_path = RAW_DIR / f"p{number:03d}.json"
        if raw_path.exists():
            raw = json.loads(raw_path.read_text(encoding="utf-8"))
            raw["render"] = {"dpi": 110, "png_path": f"artifacts/final-edition/masterbook/pages/p{number:03d}.png", "sha256": image_hash}
            atomic_json(raw_path, raw)
        else:
            failures.append(number)
        print(f"page={number:03d} size={pixmap.width}x{pixmap.height} sha256={image_hash}")
    if failures:
        print(f"RENDERED_WITHOUT_JSON={failures}; render the same page range with extract.py", file=sys.stderr)
        return 1
    print(f"PASS pages={selected[0]}-{selected[-1]} count={len(selected)} dpi=110")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
