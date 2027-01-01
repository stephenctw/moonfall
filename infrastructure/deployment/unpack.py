"""Unpack a Cartesi snapshot into a fresh directory without following links."""

import shutil
import sys
import tarfile
from pathlib import Path


def unpack(archive, target):
    target.mkdir()
    remaining = 4 * 1024**3
    with tarfile.open(archive, "r|gz") as bundle:
        for index, member in enumerate(bundle):
            path = Path(member.name)
            remaining -= member.size
            if (
                path.is_absolute()
                or ".." in path.parts
                or index >= 10000
                or remaining < 0
                or not (member.isdir() or member.isfile())
            ):
                raise ValueError("Unsafe or oversized snapshot member")
            output = target / path
            if member.isdir():
                output.mkdir(parents=True, exist_ok=True)
            else:
                output.parent.mkdir(parents=True, exist_ok=True)
                with bundle.extractfile(member) as source, output.open("xb") as dest:
                    shutil.copyfileobj(source, dest)


if __name__ == "__main__":
    unpack(sys.argv[1], Path(sys.argv[2]))
