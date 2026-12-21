#!/usr/bin/env python3
"""Unit and round-trip tests for Source 2 VRF rewriting and HUD++ Enhanced."""

from __future__ import annotations

import hashlib
import importlib.util
import json
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS_DIR))

import sync_complock as sc  # noqa: E402
import test_sync_complock as tsc  # noqa: E402
import vpk_patch as vp  # noqa: E402
import vrf_panorama as vrf  # noqa: E402

REAL_HUD_VPK = Path(
    "/home/luxus/.local/share/Steam/steamapps/common/Deadlock/game/citadel/addons/pak01_dir.vpk"
)


def _make_vrf(data_payload: bytes, *, res_ver: int = 3) -> bytes:
    """Construct a valid minimal Source 2 VRF v12 buffer with RED2 + DATA blocks."""
    red2_payload = b"RED2_PLACEHOLDER"
    # Header: 16 bytes (<IHHII); block_offset_rel = 8 so block_list_pos = 16; 2 block entries = 24 bytes
    header_plus_table_len = 16 + 24
    red2_abs = header_plus_table_len
    data_abs = red2_abs + len(red2_payload)
    total_len = data_abs + len(data_payload)

    buf = bytearray()
    buf.extend(struct.pack("<IHHII", total_len, 12, res_ver, 8, 2))
    # Entry 0 at pos=16: rel_off = red2_abs - (16 + 4)
    buf.extend(b"RED2" + struct.pack("<II", red2_abs - 20, len(red2_payload)))
    # Entry 1 at pos=28: rel_off = data_abs - (28 + 4)
    buf.extend(b"DATA" + struct.pack("<II", data_abs - 32, len(data_payload)))
    buf.extend(red2_payload)
    buf.extend(data_payload)
    return bytes(buf)


def _make_vcss(css_text: str, *, image_ref_count: int = 0) -> bytes:
    body = css_text.encode("utf-8")
    crc = zlib.crc32(body) & 0xFFFFFFFF
    return _make_vrf(struct.pack("<IH", crc, image_ref_count) + body, res_ver=3)


def _make_vjs(js_text: str) -> bytes:
    return _make_vrf(js_text.encode("utf-8"), res_ver=4)


def _load_enhanced_transform():
    patch_py = ROOT_DIR / "patches" / "hud_enhanced" / "patch.py"
    spec = importlib.util.spec_from_file_location("hud_enhanced_patch", str(patch_py))
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.transform


def _synthetic_hud_entries() -> dict[str, bytes]:
    settings_js = (
        'var HudppSettings = (function () {\n'
        '  "use strict";\n'
        '  var DEFAULTS = {\n'
        '    v: 1, t: 0, gaugesOff: false, mmSize: 100\n'
        '  };\n'
        '  var TOGGLES = { gaugesOff: "HudppNoGauges", mmRings: "HudppRings" };\n'
        '  var STEPS = { mmSize: { min: 60, max: 140, step: 5, cls: "HudppMS" }, };\n'
        '})();\n'
    )
    menu_js = (
        'var HudppMenuToggle;\n'
        '(function () {\n'
        '  "use strict";\n'
        '  var FEATURES = ["ult", "gaugesOff"];\n'
        '  var TOGGLES = [\n'
        '    { key: "gaugesOff", section: "Stats", title: "Hide Stats Always", desc: "Never shows the stat gauges on the left, not even in the shop or on the scoreboard." }\n'
        '  ];\n'
        '  var STEPPERS = [\n'
        '    { key: "mmSize", title: "Size", fmt: function (v) { return v + "%"; } },\n'
        '  ];\n'
        '  var MAP_ULT = { key: "mmUlt", title: "Ult Status", desc: "A dot on the minimap icons of the other heroes: white when their ult is ready, black when it is not." };\n'
        '  TOGGLES.concat([RINGS, MAP_ULT]).forEach(function (t) {});\n'
        '  function minimapTab(parent) {\n'
        '    toggleRow(sec, MAP_ULT);\n'
        '  }\n'
        '})();\n'
    )
    clean_minimap_js = (
        '(function () {\n'
        '  "use strict";\n'
        '  function secondTick() {\n'
        '    ringTick();\n'
        '  }\n'
        '  var EVENTS = [\n'
        '    [0.5, ultTick]\n'
        '  ];\n'
        '})();\n'
    )
    return {
        "addoninfo.txt": b'"AddonInfo"\n{\n    addontitle "HUD++ - HoppCX, jcStani"\n    addonauthor "HoppCX, jcStani"\n}\n',
        "panorama/scripts/hudpp_settings.vjs_c": _make_vjs(settings_js),
        "panorama/scripts/hudpp_menu.vjs_c": _make_vjs(menu_js),
        "panorama/scripts/clean_minimap.vjs_c": _make_vjs(clean_minimap_js),
        "panorama/styles/unit_status_icons.vcss_c": _make_vcss(".statusEffect{width:30px;}"),
        "panorama/styles/hudpp_rate.vcss_c": _make_vcss(".HudppRateSrc{width:100%;}"),
        "panorama/styles/hudpp_oldbars.vcss_c": _make_vcss(".HudppOldBars{}"),
        "panorama/styles/clean_minimap.vcss_c": _make_vcss(".HudppCleanMM{}"),
        "panorama/styles/hud_minimap.vcss_c": _make_vcss(".map_button.player{width:1%;}"),
    }


class TestVrfPanorama(unittest.TestCase):
    def test_vjs_roundtrip(self) -> None:
        raw = _make_vjs("var x = 1;\n")
        self.assertEqual(vrf.read_vjs(raw), "var x = 1;\n")
        rewritten = vrf.write_vjs(raw, "var x = 12345;\n")
        self.assertEqual(vrf.read_vjs(rewritten), "var x = 12345;\n")

    def test_vcss_roundtrip_and_fail_closed(self) -> None:
        raw = _make_vcss(".foo { color: red; }")
        self.assertEqual(vrf.read_vcss(raw), ".foo { color: red; }")
        rewritten = vrf.write_vcss(raw, ".foo { color: blue; }\n.bar { width: 0px; }")
        self.assertEqual(vrf.read_vcss(rewritten), ".foo { color: blue; }\n.bar { width: 0px; }")

        with_refs = _make_vcss(".foo {}", image_ref_count=1)
        with self.assertRaises(vrf.VrfError):
            vrf.read_vcss(with_refs)
        with self.assertRaises(vrf.VrfError):
            vrf.write_vcss(with_refs, ".bar {}")

        corrupt = bytearray(raw)
        corrupt[-1] ^= 0xFF
        with self.assertRaises(vrf.VrfError):
            vrf.read_vcss(bytes(corrupt))

        with self.assertRaises(vrf.VrfError):
            vrf.read_vjs(raw[:10])


class TestHudEnhancedPatch(unittest.TestCase):
    def test_synthetic_hud_patch_and_idempotence(self) -> None:
        transform = _load_enhanced_transform()
        entries = _synthetic_hud_entries()
        out = transform(entries)

        settings_js = vrf.read_vjs(out["panorama/scripts/hudpp_settings.vjs_c"])
        self.assertIn("noZiplineBuff: false", settings_js)
        self.assertIn('noZiplineBuff: "HudppNoZiplineBuff"', settings_js)
        self.assertIn("mmIcon: 100", settings_js)
        self.assertIn("mmElev: false", settings_js)
        self.assertIn('mmElev: "HudppMapElev"', settings_js)
        self.assertIn('mmIcon: { min: 60, max: 160, step: 10, cls: "HudppMI" }', settings_js)

        menu_js = vrf.read_vjs(out["panorama/scripts/hudpp_menu.vjs_c"])
        self.assertIn('"noZiplineBuff"', menu_js)
        self.assertIn('section: "Enhanced"', menu_js)
        self.assertIn("Hide Zipline Boost Buff", menu_js)
        self.assertIn('key: "mmIcon"', menu_js)
        self.assertIn('key: "mmElev"', menu_js)
        self.assertIn("MAP_ULT, MAP_ELEV", menu_js)
        self.assertIn("toggleRow(sec, MAP_ELEV);", menu_js)

        minimap_js = vrf.read_vjs(out["panorama/scripts/clean_minimap.vjs_c"])
        self.assertIn("elevTick();", minimap_js)
        self.assertIn("syncSelfElev", minimap_js)
        self.assertIn("HudppSelfMid", minimap_js)
        self.assertIn('make("Panel", icon, "HudppMapElev")', minimap_js)

        if shutil.which("node"):
            for js_path in [
                "panorama/scripts/hudpp_settings.vjs_c",
                "panorama/scripts/hudpp_menu.vjs_c",
                "panorama/scripts/clean_minimap.vjs_c",
            ]:
                js_src = vrf.read_vjs(out[js_path])
                proc = subprocess.run(
                    [
                        "node",
                        "-e",
                        'const vm=require("vm"),fs=require("fs");new vm.Script(fs.readFileSync(0,"utf8"));',
                    ],
                    input=js_src,
                    text=True,
                    capture_output=True,
                )
                self.assertEqual(proc.returncode, 0, f"{js_path} syntax error: {proc.stderr}")

        for css_path in [
            "panorama/styles/unit_status_icons.vcss_c",
            "panorama/styles/hudpp_rate.vcss_c",
            "panorama/styles/hudpp_oldbars.vcss_c",
        ]:
            css = vrf.read_vcss(out[css_path])
            self.assertIn("HudppNoZiplineBuff", css)
            self.assertIsNone(re.search(r":not\([^)]+\):not\(", css), f"chained :not() in {css_path}")
            self.assertNotIn("clip: rect(", css)

        for css_path in [
            "panorama/styles/clean_minimap.vcss_c",
            "panorama/styles/hud_minimap.vcss_c",
        ]:
            css = vrf.read_vcss(out[css_path])
            self.assertIn("HudppMI60", css)
            self.assertIn("HudppMI160", css)
            self.assertIn("#HudppMapElev", css)
            self.assertIn("HudppSelfMid", css)
            self.assertIn("carat_up.vsvg", css)
            self.assertIn("carat_down.vsvg", css)
            self.assertIn("clip: none;", css)
            self.assertIsNone(re.search(r":not\([^)]+\):not\(", css), f"chained :not() in {css_path}")
            self.assertNotIn("clip: rect(", css)

        # Idempotent on second application
        out2 = transform(dict(out))
        self.assertEqual(
            vrf.read_vjs(out2["panorama/scripts/hudpp_settings.vjs_c"]).count("noZiplineBuff"),
            2,
        )
        self.assertEqual(
            vrf.read_vjs(out2["panorama/scripts/hudpp_settings.vjs_c"]).count("mmIcon"),
            2,
        )
        self.assertEqual(
            vrf.read_vjs(out2["panorama/scripts/clean_minimap.vjs_c"]).count("elevTick();"),
            1,
        )
        self.assertEqual(
            vrf.read_vcss(out2["panorama/styles/clean_minimap.vcss_c"]).count("\n#HudppMapElev {"),
            1,
        )

    def test_real_installed_hud_vpk_roundtrip(self) -> None:
        if not REAL_HUD_VPK.is_file():
            self.skipTest("Installed Deadlock HUD++ VPK not found on disk")
        transform = _load_enhanced_transform()
        orig_vpk = REAL_HUD_VPK.read_bytes()
        entries = vp.read_vpk(orig_vpk)
        orig_addoninfo = entries["addoninfo.txt"]

        patched_entries = transform(dict(entries))
        rebuilt_vpk = vp.build_vpk(patched_entries)
        verified_entries = vp.read_vpk(rebuilt_vpk)

        self.assertEqual(verified_entries["addoninfo.txt"], orig_addoninfo)
        settings_js = vrf.read_vjs(verified_entries["panorama/scripts/hudpp_settings.vjs_c"])
        menu_js = vrf.read_vjs(verified_entries["panorama/scripts/hudpp_menu.vjs_c"])
        minimap_js = vrf.read_vjs(verified_entries["panorama/scripts/clean_minimap.vjs_c"])
        self.assertIn("noZiplineBuff: false", settings_js)
        self.assertIn('noZiplineBuff: "HudppNoZiplineBuff"', settings_js)
        self.assertIn("mmIcon: 100", settings_js)
        self.assertIn("mmElev: false", settings_js)
        self.assertIn('mmElev: "HudppMapElev"', settings_js)
        self.assertIn('mmIcon: { min: 60, max: 160, step: 10, cls: "HudppMI" }', settings_js)
        self.assertIn('"noZiplineBuff"', menu_js)
        self.assertIn('section: "Enhanced"', menu_js)
        self.assertIn('key: "mmIcon"', menu_js)
        self.assertIn('key: "mmElev"', menu_js)
        self.assertIn("elevTick();", minimap_js)
        self.assertIn("syncSelfElev", minimap_js)

        status_css = vrf.read_vcss(verified_entries["panorama/styles/unit_status_icons.vcss_c"])
        rate_css = vrf.read_vcss(verified_entries["panorama/styles/hudpp_rate.vcss_c"])
        oldbars_css = vrf.read_vcss(verified_entries["panorama/styles/hudpp_oldbars.vcss_c"])
        clean_mm_css = vrf.read_vcss(verified_entries["panorama/styles/clean_minimap.vcss_c"])
        hud_mm_css = vrf.read_vcss(verified_entries["panorama/styles/hud_minimap.vcss_c"])
        self.assertIn("#StatusEffects .statusEffect.zipline_speed_pickup", status_css)
        self.assertIn("#hud_aura_modifiers CitadelHudModifiers_Entry", rate_css)
        self.assertIn(".center_modifiers CitadelHudModifiers_Entry", oldbars_css)
        self.assertIn("HudppMI60", clean_mm_css)
        self.assertIn("HudppMI160", clean_mm_css)
        self.assertIn("#HudppMapElev", hud_mm_css)
        self.assertIn("carat_up.vsvg", hud_mm_css)
        self.assertIn("carat_down.vsvg", hud_mm_css)


class TestSyncEnhancedPipeline(unittest.TestCase):
    def test_sync_builds_side_by_side_enhanced_and_rebuilds_on_patch_change(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            repo = root / "repo"
            parts = root / "parts"
            patches = repo / "patches"
            repo.mkdir()
            parts.mkdir()
            shutil.copytree(ROOT_DIR / "patches" / "hud_enhanced", patches / "hud_enhanced")

            vpk_default = vp.build_vpk(_synthetic_hud_entries())
            vpk_nodamage = vp.build_vpk(
                {**_synthetic_hud_entries(), "nodamage.flag": b"1"}
            )
            blobs: dict[str, bytes] = {}
            files_obj: dict[str, dict] = {}
            for key, title, vpk_bytes in [
                ("hud.vpk", "HUD++", vpk_default),
                ("hud_nodamage.vpk", "HUD++ with hidden damage numbers", vpk_nodamage),
            ]:
                full_sha = hashlib.sha256(vpk_bytes).hexdigest().lower()
                prefix = full_sha[:10]
                stem = key.removesuffix(".vpk")
                fname = f"{stem}.{prefix}.z"
                url = f"/dl/pack/{fname}"
                comp = vp.deflate_and_split(vpk_bytes)[0]
                blobs[url] = comp
                files_obj[key] = {
                    "num": 1,
                    "title": title,
                    "parts": [
                        {
                            "name": "pak01_dir.vpk",
                            "size": len(vpk_bytes),
                            "crc": zlib.crc32(vpk_bytes) & 0xFFFFFFFF,
                            "sha256": full_sha,
                            "csize": len(comp),
                            "url": url,
                        }
                    ],
                }

            pack = {
                "game": "6860",
                "revision": 100,
                "gameinfo": 'GameInfo { ConVars { fps_max "0" } }\n',
                "base": [
                    {
                        "id": "hud",
                        "title": "HUD++",
                        "pak": "hud.vpk",
                        "variants": {"nodamage": "hud_nodamage.vpk"},
                        "choice": [{"id": "cumulative", "title": "Cumulative", "default": True}],
                    }
                ],
                "group": [],
                "option": [],
                "files": files_obj,
            }
            raw_pack_json = json.dumps(pack, separators=(",", ":"))
            raw_pack_bytes = raw_pack_json.encode("utf-8")
            pub_b64, sign_fn = tsc.make_ed25519_signer(b"\x44" * 32)
            sig_b64 = sign_fn(raw_pack_bytes)
            home_html = (
                "<!doctype html><html><body>"
                f'<script id="pack-data" type="application/json">{raw_pack_json}</script>'
                "</body></html>"
            ).encode("utf-8")

            def fetch_fn(path: str, _limit: int) -> bytes:
                if path == sc.PACK_FEED_PATH:
                    return raw_pack_bytes
                if path == sc.PACK_SIG_PATH:
                    return sig_b64
                if path == "/":
                    return home_html
                return b"<html>ok</html>"

            def download_fn(path: str, dest: Path, _limit: int) -> None:
                dest.write_bytes(blobs[path])

            res1 = sc.sync_mirror(
                repo_dir=repo,
                parts_dir=parts,
                mirror_repo="baxter-society/complock",
                patches_dir=patches,
                fetched_date="2026-12-06",
                public_key_b64=pub_b64,
                sig_retry_delay=0,
                fetch_fn=fetch_fn,
                download_fn=download_fn,
            )
            self.assertTrue(res1["release_needed"])
            self.assertEqual((repo / "data" / "pack-data.json").read_text(encoding="utf-8"), raw_pack_json)

            enhanced_path = repo / "data" / "enhanced.json"
            self.assertTrue(enhanced_path.is_file())
            enhanced = json.loads(enhanced_path.read_text(encoding="utf-8"))
            self.assertEqual(enhanced["release_tag"], res1["release_tag"])
            self.assertIn("default", enhanced["hud"])
            self.assertIn("nodamage", enhanced["hud"]["variants"])

            def_piece = enhanced["hud"]["default"]["parts"][0]["pieces"][0]["filename"]
            self.assertTrue((parts / def_piece).is_file())
            # Upstream piece is also still preserved untouched.
            up_piece = files_obj["hud.vpk"]["parts"][0]["url"].rsplit("/", 1)[-1]
            self.assertTrue((parts / up_piece).is_file())

            ver = sc.verify_mirror(repo_dir=repo, parts_dir=parts, public_key_b64=pub_b64)
            self.assertEqual(ver["verified_parts"], 4)

            # Second sync without changes should be a no-op release_needed=False.
            res2 = sc.sync_mirror(
                repo_dir=repo,
                parts_dir=parts,
                mirror_repo="baxter-society/complock",
                patches_dir=patches,
                fetched_date="2026-12-06",
                public_key_b64=pub_b64,
                sig_retry_delay=0,
                fetch_fn=fetch_fn,
                download_fn=download_fn,
            )
            self.assertFalse(res2["release_needed"])
            self.assertEqual(res2["release_tag"], res1["release_tag"])

            # Editing patches/hud_enhanced/patch.py must trigger a rebuild + new release_tag.
            patch_py = patches / "hud_enhanced" / "patch.py"
            patch_py.write_text(
                patch_py.read_text(encoding="utf-8") + "\n# trigger rebuild\n",
                encoding="utf-8",
            )
            # Also tweak CSS rule slightly so compressed hash changes.
            patch_py.write_text(
                patch_py.read_text(encoding="utf-8").replace(
                    "Hide Zipline Boost Buff", "Hide Zipline Boost Buff v2"
                ),
                encoding="utf-8",
            )
            res3 = sc.sync_mirror(
                repo_dir=repo,
                parts_dir=parts,
                mirror_repo="baxter-society/complock",
                patches_dir=patches,
                fetched_date="2026-12-06",
                public_key_b64=pub_b64,
                sig_retry_delay=0,
                fetch_fn=fetch_fn,
                download_fn=download_fn,
            )
            self.assertTrue(res3["release_needed"])
            self.assertNotEqual(res3["release_tag"], res1["release_tag"])
            sc.verify_mirror(repo_dir=repo, parts_dir=parts, public_key_b64=pub_b64)


if __name__ == "__main__":
    unittest.main()
