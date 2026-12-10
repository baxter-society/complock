#!/usr/bin/env python3
"""Unit tests for scripts/publish_r2.py."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import publish_r2  # noqa: E402


class PublishR2Tests(unittest.TestCase):
    def _seed_repo(self, root: Path) -> Path:
        data = root / "data"
        data.mkdir(parents=True)
        for name in (
            "pack-data.json",
            "pack-data.mirror.json",
            "options.json",
            "gameinfo.gi",
            "meta.json",
            "manifest.json",
            "SHA256SUMS",
            "enhanced.json",
        ):
            (data / name).write_text("{}\n", encoding="utf-8")

        presets = data / "hitsound" / "presets"
        presets.mkdir(parents=True)
        (data / "hitsound" / "presets.json").write_text("[]\n", encoding="utf-8")
        (presets / "ping.pcm").write_bytes(b"\x00\x01")

        img = root / "site" / "docs" / "img"
        img.mkdir(parents=True)
        (img / "demo.webp").write_bytes(b"RIFF")

        scene = root / "site" / "docs" / "hpbars" / "scene"
        scene.mkdir(parents=True)
        (scene / "mesh.bin").write_bytes(b"MESH")

        parts = root / "parts"
        parts.mkdir(parents=True)
        (parts / "hud.1234567890.z").write_bytes(b"ZDATA")
        return parts

    def test_assets_upload_before_mutable_manifests(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            parts = self._seed_repo(root)
            seen: list[str] = []

            def fake_upload(_cmd, _bucket, key, _path, _ct, _cc):
                seen.append(key)
                return key

            with mock.patch.object(publish_r2, "upload_one", side_effect=fake_upload):
                res = publish_r2.publish_r2(
                    repo_dir=root,
                    bucket="complock-mirror",
                    parts_dir=parts,
                    include_media=True,
                    include_hpbars=True,
                    include_hitsound=True,
                    workers=1,
                )

            self.assertEqual(res["parts_count"], 1)
            self.assertEqual(res["media_count"], 1)
            self.assertEqual(res["hpbars_count"], 1)
            self.assertEqual(res["hitsound_count"], 2)

            asset_keys = {
                "dl/pack/hud.1234567890.z",
                "docs/img/demo.webp",
                "hpbars/scene/mesh.bin",
                "hitsound/presets/ping.pcm",
            }
            manifest_keys = {"index.html", "data/meta.json", "data/pack-data.json", "data/enhanced.json"}
            last_asset = max(seen.index(k) for k in asset_keys)
            first_manifest = min(seen.index(k) for k in manifest_keys)
            self.assertLess(last_asset, first_manifest)

    def test_skip_flags_omit_static_trees(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            parts = self._seed_repo(root)
            seen: list[str] = []

            def fake_upload(_cmd, _bucket, key, _path, _ct, _cc):
                seen.append(key)
                return key

            with mock.patch.object(publish_r2, "upload_one", side_effect=fake_upload):
                res = publish_r2.publish_r2(
                    repo_dir=root,
                    bucket="complock-mirror",
                    parts_dir=parts,
                    include_media=False,
                    include_hpbars=False,
                    include_hitsound=False,
                    workers=2,
                )

            self.assertEqual(res["media_count"], 0)
            self.assertEqual(res["hpbars_count"], 0)
            self.assertEqual(res["hitsound_count"], 0)
            self.assertEqual(res["parts_count"], 1)
            self.assertEqual(seen[0], "dl/pack/hud.1234567890.z")
            self.assertNotIn("docs/img/demo.webp", seen)
            self.assertNotIn("hpbars/scene/mesh.bin", seen)
            self.assertNotIn("hitsound/presets/ping.pcm", seen)

    def test_dropin_index_rejects_script_breakout(self) -> None:
        with self.assertRaises(publish_r2.PublishError):
            publish_r2.build_dropin_index_html(b'{"x":"</script><script>alert(1)"}')


if __name__ == "__main__":
    unittest.main()
