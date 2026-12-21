#!/usr/bin/env python3
"""Unit tests for Source 2 VPK v2 patching pipeline in scripts/vpk_patch.py."""

from __future__ import annotations

import hashlib
import struct
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sync_complock as sc
import vpk_patch as vp


class TestVpkRoundTripAndFooter(unittest.TestCase):
    def test_build_and_read_vpk_with_md5_footer(self) -> None:
        original = {
            "modinfo.json": b'{"id":"test"}\n',
            "addoninfo.txt": b"AddonInfo {}\n",
            "panorama/styles/unit_status_v2.vcss_c": b"\x00\x01CSS_BINARY_DATA" * 20,
            "README": b"no extension root file",
        }
        vpk = vp.build_vpk(original)
        sig, ver, tree_sz, data_sz, arch_md5_sz, other_md5_sz, sig_sz = struct.unpack_from(
            "<7I", vpk, 0
        )
        self.assertEqual(sig, vp.VPK_SIGNATURE)
        self.assertEqual(ver, 2)
        self.assertEqual(arch_md5_sz, 0)
        self.assertEqual(other_md5_sz, 48)
        self.assertEqual(sig_sz, 0)

        tree = vpk[28 : 28 + tree_sz]
        data = vpk[28 + tree_sz : 28 + tree_sz + data_sz]
        other = vpk[28 + tree_sz + data_sz : 28 + tree_sz + data_sz + 48]
        self.assertEqual(other[:16], hashlib.md5(tree).digest())
        self.assertEqual(other[16:32], hashlib.md5(b"").digest())
        self.assertEqual(
            other[32:48],
            hashlib.md5(vpk[:28] + tree + data + other[:32]).digest(),
        )

        unpacked = vp.read_vpk(vpk)
        self.assertEqual(unpacked, original)


class TestPakPatchingPipeline(unittest.TestCase):
    def _make_pack_fixture(self, parts_dir: Path) -> dict:
        vpk = vp.build_vpk(
            {
                "modinfo.json": b'{"id":"hpbars"}\n',
                "addoninfo.txt": b"orig",
                "panorama/styles/unit_status_v2.vcss_c": b"OLD_STYLE",
                "obsolete/unused.txt": b"remove me",
            }
        )
        full_sha = hashlib.sha256(vpk).hexdigest().lower()
        prefix = full_sha[:10]
        chunks = vp.deflate_and_split(vpk)
        self.assertEqual(len(chunks), 1)
        fname = f"hpbars.{prefix}.z"
        (parts_dir / fname).write_bytes(chunks[0])
        return {
            "game": "6860",
            "revision": 1,
            "gameinfo": 'GameInfo { ConVars { fps_max "0" } }',
            "base": [],
            "option": [],
            "files": {
                "hpbars.vpk": {
                    "num": 5,
                    "parts": [
                        {
                            "name": "pak05_dir.vpk",
                            "size": len(vpk),
                            "crc": zlib.crc32(vpk) & 0xFFFFFFFF,
                            "sha256": full_sha,
                            "csize": len(chunks[0]),
                            "url": f"/dl/pack/{fname}",
                        }
                    ],
                }
            },
        }

    def test_inactive_patches_dir_is_noop(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            parts = root / "parts"
            patches = root / "patches"
            parts.mkdir()
            patches.mkdir()
            (patches / "README.md").write_text("# docs only\n", encoding="utf-8")
            (patches / "hpbars.vpk").mkdir()
            (patches / "hpbars.vpk" / "remove.txt").write_text("# comment only\n\n", encoding="utf-8")

            pack = self._make_pack_fixture(parts)
            self.assertFalse(vp.has_active_patches(patches))
            out, modified = vp.apply_pak_patches(pack, parts, patches)
            self.assertFalse(modified)
            self.assertEqual(out, pack)

    def test_overlay_remove_transform_and_split_verify(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            parts = root / "parts"
            patches = root / "patches"
            parts.mkdir()
            pak_patch = patches / "hpbars.vpk"
            (pak_patch / "overlay" / "panorama" / "styles").mkdir(parents=True)
            (pak_patch / "overlay" / "panorama" / "styles" / "unit_status_v2.vcss_c").write_bytes(
                b"NEW_STYLE_" + (b"X" * 400)
            )
            (pak_patch / "overlay" / "extra.txt").write_bytes(b"added")
            (pak_patch / "remove.txt").write_text("# delete old file\nobsolete/unused.txt\n", encoding="utf-8")
            (pak_patch / "patch.py").write_text(
                "def transform(entries):\n"
                "    entries['addoninfo.txt'] = entries['addoninfo.txt'] + b'-patched'\n",
                encoding="utf-8",
            )

            pack = self._make_pack_fixture(parts)
            orig_url = pack["files"]["hpbars.vpk"]["parts"][0]["url"]
            orig_file = parts / orig_url.rsplit("/", 1)[-1]
            self.assertTrue(orig_file.is_file())
            self.assertTrue(vp.has_active_patches(patches))

            # Force a split across multiple `.z` pieces using a tiny max_piece_bytes.
            patched, modified = vp.apply_pak_patches(pack, parts, patches, max_piece_bytes=120)
            self.assertTrue(modified)
            self.assertFalse(orig_file.exists())

            part_meta = patched["files"]["hpbars.vpk"]["parts"][0]
            self.assertIsInstance(part_meta["url"], list)
            self.assertGreater(len(part_meta["url"]), 1)

            piece_paths = [parts / u.rsplit("/", 1)[-1] for u in part_meta["url"]]
            rebuilt_bytes = vp.decompress_pieces(piece_paths)
            entries = vp.read_vpk(rebuilt_bytes)
            self.assertNotIn("obsolete/unused.txt", entries)
            self.assertEqual(entries["addoninfo.txt"], b"orig-patched")
            self.assertEqual(entries["extra.txt"], b"added")
            self.assertTrue(entries["panorama/styles/unit_status_v2.vcss_c"].startswith(b"NEW_STYLE_"))

            # Confirm sync_complock.verify_part_pieces accepts the rebuilt split `.z` output.
            uncompressed_sha, _ = sc.verify_part_pieces(
                piece_paths,
                expected_size=part_meta["size"],
                expected_csize=part_meta["csize"],
                expected_crc=part_meta["crc"],
                expected_sha256=part_meta["sha256"],
                first_url=part_meta["url"][0],
            )
            self.assertEqual(uncompressed_sha, hashlib.sha256(rebuilt_bytes).hexdigest().lower())
            self.assertEqual(part_meta["sha256"], uncompressed_sha)


if __name__ == "__main__":
    unittest.main()
