#!/usr/bin/env python3
"""Generate content-addressed Piper WAV assets for the private audio bucket.

The input JSON is intentionally treated as a secret build input: it contains
the Hören transcript, while the generated manifest omits the transcript. The
manifest can therefore be handed to the upload helper without leaking answer
material. The hash algorithm mirrors ``lib/audio/provider.ts``.

Example (run in a protected local environment)::

    python3 tools/piper_audio.py generate \
      --input /path/to/hoeren-secrets.json \
      --model /path/to/de_DE-thorsten-medium.onnx \
      --output-dir /tmp/deutscher-kater-audio

The input is a JSON array of ``source_key``, ``text``, ``locale`` and
``kind`` objects. ``kind`` is ``simulation`` or ``tts`` and locale is
``de-DE`` or ``tr-TR``. Files are written as ``kind/<asset_id>.wav``.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import unicodedata
import wave
from pathlib import Path
from typing import Any


SOURCE_KEY = re.compile(r"^[A-Za-z0-9_-]{1,100}$")
VOICE = re.compile(r"^[A-Za-z0-9_-]{3,80}$")
LOCALES = {"de-DE", "tr-TR"}
KINDS = {"simulation", "tts"}
OUTPUT_FORMAT = "audio/wav"
DEFAULT_VOICES = {
    "de-DE": "de_DE-thorsten-medium",
    "tr-TR": "tr_TR-dfki-medium",
}


def normalize_text(value: str) -> str:
    return unicodedata.normalize("NFC", value).translate(
        {i: None for i in range(32) if i not in (9, 10, 13)}
    ).strip()


def asset_id(source_key: str, text: str, locale: str, voice: str) -> str:
    # JSON.stringify uses insertion order and leaves Unicode characters intact.
    payload = json.dumps(
        {
            "sourceKey": source_key,
            "text": normalize_text(text),
            "locale": locale,
            "voice": voice,
            "outputFormat": OUTPUT_FORMAT,
        },
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def parse_items(path: Path) -> list[dict[str, Any]]:
    value = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(value, list) or not value:
        raise ValueError("input must be a non-empty JSON array")
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    for index, raw in enumerate(value):
        if not isinstance(raw, dict):
            raise ValueError(f"item {index} is not an object")
        source_key = raw.get("source_key")
        text = raw.get("text")
        locale = raw.get("locale", "de-DE")
        kind = raw.get("kind", "simulation")
        voice = raw.get("voice") or DEFAULT_VOICES.get(locale)
        if (
            not isinstance(source_key, str)
            or not SOURCE_KEY.fullmatch(source_key)
            or not isinstance(text, str)
            or not normalize_text(text)
            or len(normalize_text(text)) > 4096
            or locale not in LOCALES
            or kind not in KINDS
            or not isinstance(voice, str)
            or not VOICE.fullmatch(voice)
        ):
            raise ValueError(f"invalid audio item at index {index}")
        identifier = asset_id(source_key, text, locale, voice)
        if identifier in seen:
            raise ValueError(f"duplicate content-addressed asset at index {index}")
        seen.add(identifier)
        items.append(
            {
                "asset_id": identifier,
                "source_key": source_key,
                "text": normalize_text(text),
                "locale": locale,
                "kind": kind,
                "voice": voice,
                "output_format": OUTPUT_FORMAT,
                "mime_type": "audio/wav",
                "storage_path": f"{kind}/{identifier}.wav",
            }
        )
    return items


def generate(args: argparse.Namespace) -> None:
    items = parse_items(Path(args.input))
    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    piper = args.piper_bin
    model = Path(args.model).resolve()
    if not model.is_file():
        raise FileNotFoundError(f"Piper model not found: {model}")
    for item in items:
        output = output_dir / item["storage_path"]
        output.parent.mkdir(parents=True, exist_ok=True)
        if not output.exists() or args.force:
            subprocess.run(
                [piper, "--model", str(model), "--output-file", str(output)],
                input=(item["text"] + "\n").encode("utf-8"),
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
            )
        try:
            with wave.open(str(output), "rb") as wav:
                if wav.getnframes() <= 0 or wav.getsampwidth() != 2:
                    raise ValueError("Piper output is not a non-empty PCM16 WAV")
                item["byte_length"] = output.stat().st_size
        except wave.Error as exc:
            raise ValueError(f"invalid Piper WAV: {output}") from exc
    manifest = [
        {key: value for key, value in item.items() if key not in {"text"}}
        for item in items
    ]
    manifest_path = output_dir / "manifest.json"
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"generated={len(manifest)} manifest={manifest_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    generate_parser = sub.add_parser("generate", help="generate Piper WAV assets")
    generate_parser.add_argument("--input", required=True, help="secret JSON item list")
    generate_parser.add_argument("--model", required=True, help="Piper .onnx model")
    generate_parser.add_argument("--output-dir", required=True)
    generate_parser.add_argument("--piper-bin", default="piper")
    generate_parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    if args.command == "generate":
        generate(args)


if __name__ == "__main__":
    main()
