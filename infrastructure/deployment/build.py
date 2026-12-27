"""Reuse a verified local devnet build. Public deployments bypass this helper."""

import hashlib
import os
import subprocess
from pathlib import Path

STAMP = Path(".moonfall/devnet-build")
INPUTS = [
    "Dockerfile",
    ".dockerignore",
    "cartesi.toml",
    "package-lock.json",
    "application/__init__.py",
    "application/session-actions.json",
    "application/backend/**/*",
    "infrastructure/__init__.py",
    "infrastructure/validation.py",
    "infrastructure/cartesi/*.py",
    "infrastructure/tokens/*.py",
    "infrastructure/tokens/*.json",
]


def digest(patterns):
    result = hashlib.sha256()
    for pattern in patterns:
        for path in sorted(Path(".").glob(pattern)):
            if not path.is_file() or "__pycache__" in path.parts:
                continue
            result.update(f"{path}:{path.stat().st_mode}:".encode())
            with path.open("rb") as file:
                result.update(hashlib.file_digest(file, "sha256").digest())
    return result.hexdigest()


def artifacts():
    return digest([".cartesi/image/**/*", ".cartesi/root.ext2"])


def main():
    source = digest(INPUTS)
    if (
        os.getenv("MOONFALL_REBUILD") != "1"
        and STAMP.is_file()
        and Path(".cartesi/image").is_dir()
        and STAMP.read_text() == source + artifacts()
    ):
        print("Reusing verified local Cartesi image")
        return
    STAMP.unlink(missing_ok=True)
    subprocess.run(
        ["cartesi", "build"],
        env={**os.environ, "PATH": os.environ["MOONFALL_SDK_PATH"]},
        check=True,
    )
    if source != digest(INPUTS):
        raise SystemExit("Build inputs changed. Restart the local build.")
    STAMP.write_text(source + artifacts())


if __name__ == "__main__":
    main()
