#!/usr/bin/env python3
"""Unit tests for scripts/sync_complock.py (offline, deterministic)."""

from __future__ import annotations

import hashlib
import json
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sync_complock as sc


def raw_deflate(data: bytes) -> bytes:
    comp = zlib.compressobj(level=6, method=zlib.DEFLATED, wbits=-zlib.MAX_WBITS)
    return comp.compress(data) + comp.flush()


def encode_cfemail(email: str, key: int) -> str:
    return f"{key:02x}" + "".join(f"{b ^ key:02x}" for b in email.encode("utf-8"))


def make_synthetic_vpk(payload: bytes) -> tuple[bytes, int, int, str]:
    vpk = sc.VPK_MAGIC + payload
    crc = zlib.crc32(vpk) & 0xFFFFFFFF
    sha = hashlib.sha256(vpk).hexdigest().lower()
    return vpk, len(vpk), crc, sha


class TestCloudflareNormalization(unittest.TestCase):
    def test_decode_and_normalize_html_is_deterministic_across_keys(self) -> None:
        email = "hello@deadlockconfig.com"
        k1 = encode_cfemail(email, 0xCA)
        k2 = encode_cfemail(email, 0x3F)
        html1 = (
            f'<p>Contact: <a href="/cdn-cgi/l/email-protection#{k1}">'
            f'<span class="__cf_email__" data-cfemail="{k1}">[email&#160;protected]</span></a></p>'
            '<script data-cfasync="false" src="/cdn-cgi/scripts/5c5dd728/cloudflare-static/email-decode.min.js"></script>'
        )
        html2 = (
            f'<p>Contact: <a href="/cdn-cgi/l/email-protection#{k2}">'
            f'<span data-cfemail="{k2}" class="__cf_email__">[email&#160;protected]</span></a></p>'
            '<script src="/cdn-cgi/scripts/5c5dd728/cloudflare-static/email-decode.min.js"></script>'
        )
        norm1 = sc.normalize_html(html1)
        norm2 = sc.normalize_html(html2)
        self.assertEqual(norm1, norm2)
        self.assertEqual(
            norm1,
            '<p>Contact: <a href="mailto:hello@deadlockconfig.com">hello@deadlockconfig.com</a></p>',
        )

    def test_standalone_cf_span_is_decoded(self) -> None:
        k = encode_cfemail("a&b@example.com", 0x55)
        out = sc.normalize_html(f'<span data-cfemail="{k}" class="__cf_email__">[email protected]</span>')
        self.assertEqual(out, "a&amp;b@example.com")

    def test_cf_beacon_script_is_stripped(self) -> None:
        html_with_beacon = (
            "<footer>ok</footer>\n"
            '<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/v123" '
            'data-cf-beacon=\'{"token":"abc"}\' crossorigin="anonymous"></script>\n'
            "</body>"
        )
        self.assertEqual(sc.normalize_html(html_with_beacon), "<footer>ok</footer>\n</body>")


class TestUrlAndPartVerification(unittest.TestCase):
    def test_url_sha_prefix(self) -> None:
        self.assertEqual(sc.url_sha_prefix("/dl/pack/hud.ce44e80c3b.z"), "ce44e80c3b")
        self.assertEqual(sc.url_sha_prefix("/dl/pack/nocloth_dir.62652119c3.0.z"), "62652119c3")
        self.assertIsNone(sc.url_sha_prefix("/dl/pack/hud.vpk"))
        self.assertIsNone(sc.url_sha_prefix("/dl/pack/hud.12.z"))

    def test_validate_site_rel_url_rejects_unsafe_paths(self) -> None:
        self.assertEqual(
            sc.validate_site_rel_url("/docs/img/a.webp?v=123"),
            ("/docs/img/a.webp?v=123", "/docs/img/a.webp"),
        )
        for bad in [
            "",
            "https://evil.example/a.z",
            "//evil.example/a.z",
            "/docs/../secret",
            "/docs\\a",
            "/docs/a b",
            "relative/path",
        ]:
            with self.assertRaises(sc.SyncError, msg=f"expected rejection for {bad!r}"):
                sc.validate_site_rel_url(bad)

    def test_verify_single_and_split_vpk_parts(self) -> None:
        vpk, size, crc, sha = make_synthetic_vpk(b"deadlock-complock-test-" * 50)
        compressed = raw_deflate(vpk)
        prefix = sha[:10]

        with tempfile.TemporaryDirectory() as tmp:
            t = Path(tmp)
            p_single = t / f"testpak.{prefix}.z"
            p_single.write_bytes(compressed)
            got_sha, recs = sc.verify_part_pieces(
                [p_single],
                expected_size=size,
                expected_csize=len(compressed),
                expected_crc=crc,
                first_url=f"/dl/pack/{p_single.name}",
            )
            self.assertEqual(got_sha, sha)
            self.assertEqual(recs[0]["size"], len(compressed))

            # Split across 2 pieces
            mid = len(compressed) // 2
            p0 = t / f"split.{prefix}.0.z"
            p1 = t / f"split.{prefix}.1.z"
            p0.write_bytes(compressed[:mid])
            p1.write_bytes(compressed[mid:])
            got_sha2, recs2 = sc.verify_part_pieces(
                [p0, p1],
                expected_size=size,
                expected_csize=len(compressed),
                expected_crc=crc,
                first_url=f"/dl/pack/{p0.name}",
            )
            self.assertEqual(got_sha2, sha)
            self.assertEqual(len(recs2), 2)

            # Failure cases
            with self.assertRaises(sc.SyncError):
                sc.verify_part_pieces(
                    [p_single],
                    expected_size=size,
                    expected_csize=len(compressed) + 1,
                    expected_crc=crc,
                    first_url=f"/dl/pack/{p_single.name}",
                )
            with self.assertRaises(sc.SyncError):
                sc.verify_part_pieces(
                    [p_single],
                    expected_size=size,
                    expected_csize=len(compressed),
                    expected_crc=crc ^ 1,
                    first_url=f"/dl/pack/{p_single.name}",
                )
            with self.assertRaises(sc.SyncError):
                sc.verify_part_pieces(
                    [p_single],
                    expected_size=size + 1,
                    expected_csize=len(compressed),
                    expected_crc=crc,
                    first_url=f"/dl/pack/{p_single.name}",
                )
            bad_prefix_path = t / "testpak.deadbeef00.z"
            bad_prefix_path.write_bytes(compressed)
            with self.assertRaises(sc.SyncError):
                sc.verify_part_pieces(
                    [bad_prefix_path],
                    expected_size=size,
                    expected_csize=len(compressed),
                    expected_crc=crc,
                    first_url="/dl/pack/testpak.deadbeef00.z",
                )

            non_vpk = raw_deflate(b"NOT_A_VPK_HEADER")
            p_bad = t / "bad.z"
            p_bad.write_bytes(non_vpk)
            with self.assertRaises(sc.SyncError):
                sc.verify_part_pieces(
                    [p_bad],
                    expected_size=16,
                    expected_csize=len(non_vpk),
                    expected_crc=zlib.crc32(b"NOT_A_VPK_HEADER") & 0xFFFFFFFF,
                    first_url="/dl/pack/bad.z",
                )


class TestEndToEndMirrorSync(unittest.TestCase):
    def _build_fixture(self) -> tuple[dict[str, bytes], bytes, str, str]:
        vpk1, sz1, crc1, sha1 = make_synthetic_vpk(b"hud-content-" * 30)
        z1 = raw_deflate(vpk1)
        u1 = f"/dl/pack/hud.{sha1[:10]}.z"

        vpk2, sz2, crc2, sha2 = make_synthetic_vpk(b"nocloth-content-" * 40)
        z2 = raw_deflate(vpk2)
        mid = len(z2) // 2
        u2_0 = f"/dl/pack/nocloth.{sha2[:10]}.0.z"
        u2_1 = f"/dl/pack/nocloth.{sha2[:10]}.1.z"

        pack_obj = {
            "game": "6860",
            "gameinfo": 'GameInfo {\n\tConVars {\n\t\tfps_max "0"\n\t}\n}\n',
            "base": [{"id": "hud", "title": "HUD++", "pak": "hud.vpk"}],
            "option": [
                {
                    "id": "cloth",
                    "title": "No cloth",
                    "pak": "nocloth_dir.vpk",
                    "before": "/docs/img/cloth-before.webp?v=111",
                    "after": "/docs/img/cloth-after.webp?v=222",
                }
            ],
            "files": {
                "hud.vpk": {
                    "num": 1,
                    "parts": [
                        {
                            "name": "pak01_dir.vpk",
                            "size": sz1,
                            "crc": crc1,
                            "csize": len(z1),
                            "url": u1,
                        }
                    ],
                },
                "nocloth_dir.vpk": {
                    "num": 7,
                    "parts": [
                        {
                            "name": "pak07_dir.vpk",
                            "size": sz2,
                            "crc": crc2,
                            "csize": len(z2),
                            "url": [u2_0, u2_1],
                        }
                    ],
                },
            },
        }
        pack_raw_str = json.dumps(pack_obj, separators=(",", ":"))
        homepage = (
            '<!doctype html><html><head>'
            '<link rel="stylesheet" href="/style.css?v=abc">'
            '</head><body>'
            '<a href="/docs/about/">About</a>'
            f'<script id="pack-data" type="application/json">{pack_raw_str}</script>'
            '</body></html>'
        ).encode("utf-8")

        scene_js = (
            'var HpScene = {"dir":"scene/","hero":{"file":"hero.bin"},'
            '"tex":"range.webp"};'
        ).encode("utf-8")
        hpbars_js = b'var H = { BASE_PAK: "/dl/game/citadel/addons/hpbars.vpk" };'

        site_map: dict[str, bytes] = {
            "/": homepage,
            "/docs/about/": (
                f'<a href="/cdn-cgi/l/email-protection#{encode_cfemail("hi@deadlockconfig.com", 0x12)}">'
                f'<span class="__cf_email__" data-cfemail="{encode_cfemail("hi@deadlockconfig.com", 0x12)}">[email]</span></a>'
            ).encode("utf-8"),
            "/docs/benchmarks/": b"<html>benchmarks</html>",
            "/docs/changelog/": b"<html>changelog</html>",
            "/docs/cvars/": b"<html>cvars</html>",
            "/docs/guide/": b"<html>guide</html>",
            "/docs/hitsound/": b"<html>hitsound</html>",
            "/docs/hpbars/": (
                b'<html><script src="/docs/hpbars/scene.js?v=1"></script>'
                b'<script src="/docs/hpbars/hpbars.js?v=1"></script></html>'
            ),
            "/docs/privacy/": b"<html>privacy</html>",
            "/style.css?v=abc": b"@font-face { src: url(/fonts/archivo.woff2); }",
            "/fonts/archivo.woff2": b"WOF2FONT",
            "/docs/img/cloth-before.webp?v=111": b"WEBP1",
            "/docs/img/cloth-after.webp?v=222": b"WEBP2",
            "/docs/hpbars/scene.js?v=1": scene_js,
            "/docs/hpbars/hpbars.js?v=1": hpbars_js,
            "/docs/hpbars/scene/hero.bin": b"HERO",
            "/docs/hpbars/scene/range.webp": b"RANGE",
            "/dl/game/citadel/addons/hpbars.vpk": b"BASEVPK",
            u1: z1,
            u2_0: z2[:mid],
            u2_1: z2[mid:],
        }
        return site_map, pack_raw_str.encode("utf-8"), u1, u2_0

    def test_sync_verify_idempotency_and_orphan_pruning(self) -> None:
        site_map, pack_raw_bytes, _, _ = self._build_fixture()
        download_calls: list[str] = []

        def fake_fetch(path: str, _limit: int) -> bytes:
            if path in site_map:
                return site_map[path]
            clean = path.split("?", 1)[0]
            if clean in site_map:
                return site_map[clean]
            raise sc.SyncError(f"404: {path}")

        def fake_download(path: str, dest: Path, _limit: int) -> None:
            download_calls.append(path)
            sc.write_atomic(dest, site_map[path])

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            repo = root / "repo"
            parts1 = root / "parts1"
            parts2 = root / "parts2"
            repo.mkdir()
            # Plant a stale file that must be pruned.
            stale = repo / "site" / "docs" / "stale" / "old.txt"
            stale.parent.mkdir(parents=True)
            stale.write_bytes(b"stale")

            res1 = sc.sync_mirror(
                repo_dir=repo,
                parts_dir=parts1,
                mirror_repo="baxter-society/complock",
                fetched_date="2026-12-06",
                fetch_fn=fake_fetch,
                download_fn=fake_download,
            )
            self.assertTrue(res1["release_needed"])
            self.assertTrue(res1["pack_changed"])
            self.assertTrue(res1["site_changed"])
            self.assertEqual(len(download_calls), 3)
            self.assertFalse(stale.exists())
            self.assertEqual((repo / "data" / "pack-data.json").read_bytes(), pack_raw_bytes)
            self.assertTrue((repo / "site" / "docs" / "hpbars" / "scene" / "hero.bin").is_file())
            self.assertTrue((repo / "site" / "dl" / "game" / "citadel" / "addons" / "hpbars.vpk").is_file())

            # Check mirror JSON URL rewriting
            mirror_json = json.loads((repo / "data" / "pack-data.mirror.json").read_text("utf-8"))
            tag = res1["release_tag"]
            hud_url = mirror_json["files"]["hud.vpk"]["parts"][0]["url"]
            self.assertIsInstance(hud_url, str)
            self.assertTrue(hud_url.startswith(f"https://github.com/baxter-society/complock/releases/download/{tag}/hud."))
            nocloth_urls = mirror_json["files"]["nocloth_dir.vpk"]["parts"][0]["url"]
            self.assertIsInstance(nocloth_urls, list)
            self.assertEqual(len(nocloth_urls), 2)

            ver1 = sc.verify_mirror(repo_dir=repo, parts_dir=parts1)
            self.assertEqual(ver1["verified_parts"], 2)

            # Second sync with rotated Cloudflare cfemail key must be a total no-op and avoid re-downloading .z parts.
            site_map["/docs/about/"] = (
                f'<a href="/cdn-cgi/l/email-protection#{encode_cfemail("hi@deadlockconfig.com", 0x99)}">'
                f'<span class="__cf_email__" data-cfemail="{encode_cfemail("hi@deadlockconfig.com", 0x99)}">[email]</span></a>'
            ).encode("utf-8")
            download_calls.clear()
            res2 = sc.sync_mirror(
                repo_dir=repo,
                parts_dir=parts2,
                mirror_repo="baxter-society/complock",
                fetched_date="2026-12-07",
                fetch_fn=fake_fetch,
                download_fn=fake_download,
            )
            self.assertEqual(download_calls, [])
            self.assertFalse(res2["release_needed"])
            self.assertFalse(res2["pack_changed"])
            self.assertFalse(res2["site_changed"])
            self.assertEqual(
                json.loads((repo / "data" / "meta.json").read_text("utf-8"))["fetched"],
                "2026-12-06",
            )


if __name__ == "__main__":
    unittest.main()
