"""The devnet cache must rebuild after a source or artifact change."""

import os
import tempfile
import unittest
from contextlib import chdir
from pathlib import Path
from unittest.mock import patch

from infrastructure.deployment import build


class BuildCacheTest(unittest.TestCase):
    def test_cache_is_local_and_checks_image_and_source(self):
        with (
            tempfile.TemporaryDirectory() as root,
            chdir(root),
            patch.dict(
                os.environ, {"MOONFALL_SDK_PATH": "sdk", "MOONFALL_REBUILD": "0"}
            ),
            patch.object(build.subprocess, "run") as run,
        ):
            Path(".moonfall").mkdir()
            Path(".cartesi/image").mkdir(parents=True)
            Path("application/backend").mkdir(parents=True)
            image = Path(".cartesi/image/hash")
            image.write_bytes(b"one")
            build.main()
            build.main()
            self.assertEqual(run.call_count, 1)
            image.write_bytes(b"two")
            build.main()
            self.assertEqual(run.call_count, 2)
            Path("application/backend/pack.py").write_text("change")
            build.main()
            self.assertEqual(run.call_count, 3)
            os.environ["MOONFALL_REBUILD"] = "1"
            build.main()
            self.assertEqual(run.call_count, 4)
            run.side_effect = RuntimeError()
            with self.assertRaises(RuntimeError):
                build.main()
            self.assertFalse(build.STAMP.exists())
