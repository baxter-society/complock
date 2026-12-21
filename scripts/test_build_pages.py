#!/usr/bin/env python3
"""Unit tests for scripts/build_pages.py."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_pages  # noqa: E402


class BuildPagesTests(unittest.TestCase):
    def _seed_repo(self, root: Path) -> Path:
        data = root / "data"
        data.mkdir(parents=True)
        for name in (*build_pages.REQUIRED_DATA_FILES, "pack-data.json.sig", "enhanced.json"):
            (data / name).write_text("{}\n", encoding="utf-8")

        presets = data / "hitsound" / "presets"
        presets.mkdir(parents=True)
        (data / "hitsound" / "presets.json").write_text("[]\n", encoding="utf-8")
        (data / "hitsound" / "templates.json").write_text("{}\n", encoding="utf-8")
        (presets / "ping.pcm").write_bytes(b"\x00\x01")

        img = root / "site" / "docs" / "img"
        img.mkdir(parents=True)
        (img / "demo.webp").write_bytes(b"RIFF")

        vpk_dir = root / "site" / "dl" / "game" / "citadel" / "addons"
        vpk_dir.mkdir(parents=True)
        (vpk_dir / "hpbars.vpk").write_bytes(b"VPK")

        scene = root / "site" / "docs" / "hpbars" / "scene"
        scene.mkdir(parents=True)
        (scene / "mesh.bin").write_bytes(b"MESH")

        web_dist = root / "web" / "dist"
        (web_dist / "hitsound").mkdir(parents=True)
        (web_dist / "hpbars").mkdir(parents=True)
        (web_dist / "assets").mkdir(parents=True)
        (web_dist / "hitsound" / "index.html").write_text("<html>hitsound</html>", encoding="utf-8")
        (web_dist / "hpbars" / "index.html").write_text("<html>hpbars</html>", encoding="utf-8")
        (web_dist / "assets" / "app.js").write_text("console.log('ok');", encoding="utf-8")
        return web_dist

    def test_stages_data_builders_and_static_assets(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            web_dist = self._seed_repo(root)
            out_dir = root / "_site"

            res = build_pages.build_pages(repo_dir=root, out_dir=out_dir, web_dist=web_dist)
            self.assertEqual(res["data_count"], 10)
            self.assertEqual(res["web_count"], 3)
            self.assertEqual(res["hitsound_count"], 3)
            self.assertEqual(res["hpbars_count"], 2)
            self.assertEqual(res["media_count"], 1)

            for rel in (
                ".nojekyll",
                "index.html",
                "meta.json",
                "pack-data.json",
                "pack-data.json.sig",
                "public-key.txt",
                "enhanced.json",
                "hitsound/index.html",
                "hitsound/presets.json",
                "hitsound/templates.json",
                "hitsound/presets/ping.pcm",
                "hpbars/index.html",
                "hpbars/base.vpk",
                "hpbars/scene/mesh.bin",
                "docs/img/demo.webp",
                "assets/app.js",
            ):
                self.assertTrue((out_dir / rel).is_file(), f"missing {rel}")

            index_html = (out_dir / "index.html").read_text(encoding="utf-8")
            self.assertIn('<script id="pack-data" type="application/json">', index_html)

    def test_rejects_script_breakout_in_pack_data(self) -> None:
        with self.assertRaises(build_pages.PagesBuildError):
            build_pages.build_index_html(b'{"x":"</script><script>alert(1)"}')


if __name__ == "__main__":
    unittest.main()
