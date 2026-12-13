#!/usr/bin/env python3
"""Verify the active R19 handoff with the project Node.js runtime."""
from pathlib import Path
import subprocess

def main():
    root = Path(__file__).resolve().parents[1]
    return subprocess.run(
        ["node", str(root / "tools/masterbook/r19-handoff-verify.mjs")],
        cwd=root, check=False,
    ).returncode

if __name__ == "__main__":
    raise SystemExit(main())
