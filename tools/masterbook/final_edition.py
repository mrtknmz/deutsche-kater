"""Read-only preflight for the two local, corrected Final Edition inputs."""
import hashlib
import json
from pathlib import Path

import fitz

BOOKS = json.loads(Path(__file__).with_name("final-edition.json").read_text(encoding="utf-8"))
DOWNLOADS = Path.home() / "Downloads"


def verify(name):
    book = BOOKS[name]
    path = DOWNLOADS / book["file"]
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != book["sha256"]:
        raise ValueError(f"Unexpected edition: {path.name}")
    with fitz.open(stream=data, filetype="pdf") as pdf:
        if pdf.needs_pass or pdf.is_repaired or len(pdf) != book["pages"]:
            raise ValueError(f"Invalid document: {path.name}")
        for page in pdf:
            pix = page.get_pixmap(matrix=fitz.Matrix(.4, .4))
            if not pix.width or not pix.height or (page.number and not page.get_text().strip()):
                raise ValueError(f"Unreadable page {page.number + 1}: {path.name}")
        print(f"PASS {name}: {len(pdf)} pages, SHA-256 matched")


if __name__ == "__main__":
    for key in ("masterbook", "wortschatzbook"):
        verify(key)
