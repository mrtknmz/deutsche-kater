"""Extract lexical headings, never distribute Goethe's example sentences.

The source PDFs remain private audit inputs. Physical page and heading are
retained for every bank record; the published examples are written separately.
"""
import fitz
import hashlib
import json
import pathlib
import re
import unicodedata

ROOT = pathlib.Path(__file__).resolve().parents[2]
ART = ROOT / "artifacts/r19/P28/sources"
OUT = ROOT / "content/wortliste"
SOURCES = json.loads((ART / "source-index.json").read_text())


def head_lines(page, lo, hi):
    lines = []
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            y = line["bbox"][1]
            if not 76 < y < 778:
                continue
            chars = [c for s in line["spans"] for c in s["chars"] if lo - .5 <= c["bbox"][0] < hi]
            text = "".join(c["c"] for c in chars).strip()
            if text:
                lines.append((y, text))
    return sorted(lines)


def groups(source):
    name = source["id"]
    doc = fitz.open(ROOT / source["path"])
    settings = {"a1": (9, 27, [(130, 232)]), "a2": (8, 31, [(25, 105.2), (295, 374.1)]), "b1": (16, 102, [(25, 130), (300, 409.8)])}
    start, end, columns = settings[name]
    for pi in range(start - 1, end):
        for col, (lo, hi) in enumerate(columns):
            current, last_y = [], None
            for y, text in head_lines(doc[pi], lo, hi):
                if re.fullmatch(r"[A-ZÄÖÜ]|[0-9]+|WORTLISTE", text) or "ALPHABETISCH" in text or "Alphabetischer" in text:
                    continue
                # Main headings are separated by > 11pt; conjugation wraps are 11pt.
                new = bool(current) and (y - last_y > (12 if name == "a1" else 12.5))
                if name == "a1" and current and re.match(r"^(der|die|das)\b",current[0]) and current[-1].endswith("-") and text[:1].islower() and y-last_y<14:
                    new = False
                if name == "a2" and current and not re.match(r"^(der|die|das)\b",current[0]) and (re.match(r"^(?:hat|ist|war|wurde|sind|haben)\b",text) or current[-1].endswith(",") and not re.match(r"^(der|die|das)\b",text)):
                    new = False
                if current and re.match(r"^(?:der|die|das)(?:/|\s)",text):
                    new = True
                if new:
                    yield pi + 1, col, " ".join(current)
                    current = []
                current.append(text)
                last_y = y
            if current:
                yield pi + 1, col, " ".join(current)


def clean(raw):
    text = unicodedata.normalize("NFC", raw).replace("\u00ad", "")
    text = re.sub(r"-\s+([a-zäöüß])", r"\1", text)
    text = re.sub(r"\s+", " ", text).strip()
    # Cross-references and regional labels are not part of the lemma.
    text = re.split(r"→", text)[0].strip()
    text = re.sub(r"\((?:D|A|CH)(?:,\s*(?:D|A|CH))*\)", "", text).strip()
    first = text.split(",")[0].strip()
    first = re.sub(r"\((?:Sg\.|Sing\.|Pl\.|Plural|pl\.)\)", "", first).strip()
    reflexive = "(sich)" in first or first.startswith("sich ")
    first = first.replace("(sich)", "").strip()
    noun = re.match(r"^(der|die|das)\s+(.+)$", first)
    article = noun[1] if noun else None
    lemma = noun[2].strip() if noun else first
    # Exclude stems, pronunciation fragments, and ambiguous combined headings.
    if not re.fullmatch(r"[^\W\d_]+(?:[- ][^\W\d_]+){0,3}", lemma) or len(lemma) < 2:
        return None
    if lemma.endswith("-") or lemma.startswith("-") or (not noun and any(x in text for x in ["hat ", "ist "]) and not lemma.endswith(("en", "n"))):
        return None
    if not noun and re.match(r"^(?:hat|ist|war|wurde|sind|haben)\s",lemma):
        return None
    kind = "noun" if noun else "verb" if (lemma.endswith(("en", "n")) and re.search(r"\b(?:hat|ist|haben|sind)\b", text)) or reflexive else "other"
    return dict(lemma=lemma, article=article, kind=kind, reflexive=reflexive, sourceHeading=text)


def main():
    all_rows, excluded = [], []
    for src in SOURCES[:3]:
        assert hashlib.sha256((ROOT / src["path"]).read_bytes()).hexdigest() == src["sha256"]
        for page, col, raw in groups(src):
            row = clean(raw)
            if row:
                all_rows.append({**row, "level": src["id"].upper(), "source": src["id"], "page": page})
            else:
                excluded.append({"source": src["id"], "page": page, "heading": raw})
    (ART / "lexical-candidates.json").write_text(json.dumps(all_rows, ensure_ascii=False, indent=2))
    (ART / "lexical-exclusions.json").write_text(json.dumps(excluded, ensure_ascii=False, indent=2))
    print(json.dumps({"candidates": {s["id"]: sum(r["source"] == s["id"] for r in all_rows) for s in SOURCES[:3]}, "excluded":len(excluded)}))


if __name__ == "__main__":
    main()
