"""Package only reviewed files. Keep local configuration and runtime data private."""

import hashlib
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "ops/package-files.txt"


def build():
    names = MANIFEST.read_text().splitlines()
    if names != sorted(set(names)):
        raise ValueError("Expected unique, sorted package files")
    output = ROOT / ".moonfall/moonfall-handoff.zip"
    output.parent.mkdir(exist_ok=True)
    checks = []
    with ZipFile(output, "w") as bundle:
        for name in names:
            path = ROOT / name
            if (
                not path.is_file()
                or path.resolve() != path
                or not path.is_relative_to(ROOT)
                or Path(name).is_absolute()
                or any(part.startswith(".") for part in path.relative_to(ROOT).parts)
                and name not in {".dockerignore", ".env.example", ".gitignore"}
            ):
                raise ValueError(f"Invalid package file {name}")
            data = path.read_bytes()
            if name == ".env.example" and any(
                line.strip() and not line.startswith("#") and not line.endswith("=")
                for line in data.decode().splitlines()
            ):
                raise ValueError("Expected empty environment settings")
            item = ZipInfo(name)
            item.external_attr = (
                0o100755 if name in {"scripts/seed-epoch", "start"} else 0o100644
            ) << 16
            bundle.writestr(item, data, ZIP_DEFLATED)
            checks.append(f"{hashlib.sha256(data).hexdigest()}  {name}\n")
        bundle.writestr(ZipInfo("SHA256SUMS"), "".join(checks))
    print(hashlib.sha256(output.read_bytes()).hexdigest(), output)


if __name__ == "__main__":
    build()
