"""Build a static, self-contained practice site with a pinned Python runtime."""

import hashlib
import json
import shutil
import subprocess
from pathlib import Path

CACHE = Path(".moonfall/runtime")
DEST = Path(".moonfall/demo/runtime")
BASE = "https://cdn.jsdelivr.net/pyodide/v0.28.3/full/"
CORE = {
    "pyodide-lock.json": "f6e6f42f451f42affbbcddb00e8c9a3278dcbf399f57aab9f3f568839a7ff4a6",
    "pyodide.asm.js": "b22e5831eade9ff10e6fe2c811c68688cd91f10154377b4f80debcf5bafa1e56",
    "pyodide.asm.wasm": "5effb6a1a6cc4a1a85bec4622701aa797c031e1de923cbbaf2ad47abdc4ab325",
    "pyodide.js": "24a458425dcb4ea9836eb5ce26701d18cb769374e2b79247602ba605bf093278",
    "python_stdlib.zip": "71fee17f88a6260ec8c9c7c063533ee59c021fdc88a1ce76247378d3c4a35f4c",
}


def copy_verified(filename, digest):
    path = CACHE / filename
    if not path.exists():
        subprocess.run(
            ["curl", "--retry", "3", "-fsSL", BASE + filename, "-o", str(path)],
            check=True,
        )
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Checksum mismatch. Remove {path} and retry.")
    shutil.copyfile(path, DEST / filename)


def build():
    CACHE.mkdir(parents=True, exist_ok=True)
    DEST.mkdir(parents=True, exist_ok=True)
    for filename, digest in CORE.items():
        copy_verified(filename, digest)
    packages = json.loads((DEST / "pyodide-lock.json").read_text())["packages"]
    pending = {"cryptography"}
    seen = set()
    while pending:
        name = pending.pop()
        package = packages[name]
        copy_verified(package["file_name"], package["sha256"])
        seen.add(name)
        pending.update(set(package["depends"]) - seen)
    paths = [
        "application/__init__.py",
        "application/session-actions.json",
        "infrastructure/__init__.py",
        "infrastructure/demo/__init__.py",
        "infrastructure/tokens/__init__.py",
        "infrastructure/tokens/assets.py",
        "infrastructure/validation.py",
    ]
    paths.extend(str(p) for p in Path("application/backend").glob("*.py"))
    (DEST / "game.json").write_text(json.dumps({p: Path(p).read_text() for p in paths}))
    shutil.copyfile("infrastructure/demo/worker.js", DEST / "worker.js")


if __name__ == "__main__":
    build()
