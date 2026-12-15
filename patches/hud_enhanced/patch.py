#!/usr/bin/env python3
"""Zero-performance-impact HUD++ Enhanced patcher."""

from __future__ import annotations

import sys
from pathlib import Path

_SCRIPTS_DIR = Path(__file__).resolve().parents[2] / "scripts"
if str(_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS_DIR))

from vpk_patch import VpkPatchError  # noqa: E402
import vrf_panorama as vrf  # noqa: E402

ENHANCEMENTS = [
    {
        "id": "noZiplineBuff",
        "title": "Hide Zipline Boost Buff",
        "desc": "Adds an in-game HUD++ toggle to hide the Zipline Boost buff duration indicator.",
    },
    {
        "id": "mmIcon",
        "title": "Minimap Hero Icon Size",
        "desc": "Adds a 60%-160% slider in the HUD++ Minimap tab to scale hero icons.",
    },
    {
        "id": "mmElev",
        "title": "Minimap Hero Elevation",
        "desc": "Adds a HUD++ Minimap toggle showing green up or orange down arrows for heroes above or below your level.",
    },
]

_SETTINGS_PATH = "panorama/scripts/hudpp_settings.vjs_c"
_MENU_PATH = "panorama/scripts/hudpp_menu.vjs_c"
_MINIMAP_JS_PATH = "panorama/scripts/clean_minimap.vjs_c"
_STATUS_CSS_PATH = "panorama/styles/unit_status_icons.vcss_c"
_RATE_CSS_PATH = "panorama/styles/hudpp_rate.vcss_c"
_OLDBARS_CSS_PATH = "panorama/styles/hudpp_oldbars.vcss_c"
_CLEAN_MM_CSS_PATH = "panorama/styles/clean_minimap.vcss_c"
_HUD_MM_CSS_PATH = "panorama/styles/hud_minimap.vcss_c"

_STATUS_CSS_RULE = (
    "\n"
    "CitadelHud.HudppHud.HudppNoZiplineBuff #StatusEffects .statusEffect.zipline_speed_pickup,\n"
    ".HudppHud.HudppNoZiplineBuff #StatusEffects .statusEffect.zipline_speed_pickup,\n"
    "CitadelHud.HudppHud.HudppNoZiplineBuff #StatusEffects .statusEffect.modifier_zipline_boost,\n"
    ".HudppHud.HudppNoZiplineBuff #StatusEffects .statusEffect.modifier_zipline_boost,\n"
    "CitadelHud.HudppHud.HudppNoZiplineBuff #StatusEffects .statusEffect.MODIFIER_STATE_USING_ZIPLINE_BOOST,\n"
    ".HudppHud.HudppNoZiplineBuff #StatusEffects .statusEffect.MODIFIER_STATE_USING_ZIPLINE_BOOST { visibility: collapse; width: 0px; height: 0px; margin: 0px; }\n"
)

_RATE_CSS_RULE = (
    "\n"
    "CitadelHud.HudppHud.HudppNoZiplineBuff #hud_aura_modifiers CitadelHudModifiers_Entry.zipline_speed_pickup,\n"
    "CitadelHud.HudppHud.HudppNoZiplineBuff #hud_aura_modifiers CitadelHudModifiers_Entry.modifier_zipline_boost,\n"
    "CitadelHud.HudppHud.HudppNoZiplineBuff #hud_aura_modifiers CitadelHudModifiers_Entry.modifier_street_brawl_round_start_zipline_boost,\n"
    "CitadelHud.HudppHud.HudppNoZiplineBuff #hud_aura_modifiers CitadelHudModifiers_Entry.MODIFIER_STATE_USING_ZIPLINE_BOOST { visibility: collapse; width: 0px; height: 0px; margin: 0px; }\n"
)

_OLDBARS_CSS_RULE = (
    "\n"
    "CitadelHud.HudppHud.HudppNoZiplineBuff .center_modifiers CitadelHudModifiers_Entry.zipline_speed_pickup,\n"
    "CitadelHud.HudppHud.HudppNoZiplineBuff .center_modifiers CitadelHudModifiers_Entry.modifier_zipline_boost,\n"
    "CitadelHud.HudppHud.HudppNoZiplineBuff .center_modifiers CitadelHudModifiers_Entry.MODIFIER_STATE_USING_ZIPLINE_BOOST { visibility: collapse; width: 0px; height: 0px; margin: 0px; }\n"
)

_MINIMAP_ELEV_JS = (
    "\n"
    "  var elevMap = null, elevSelf = null, elevMapHooked = null, elevSelfHooked = null, elevScanMs = 0, elevHi = false, elevLo = false, elevMid = false;\n"
    "\n"
    "  function syncSelfElev() {\n"
    '    var on = !hideout && root.BHasClass("HudppMapElev");\n'
    "    var hi = false, lo = false, mid = false;\n"
    "    if (on && ok(elevMap)) {\n"
    '      hi = ok(elevSelf) && elevSelf.BHasClass("arrowUp");\n'
    '      lo = !hi && (elevMap.BHasClass("is_underground") || elevMap.BHasClass("in_tunnels") || (ok(elevSelf) && elevSelf.BHasClass("arrowDown")));\n'
    "      mid = !hi && !lo;\n"
    "    }\n"
    '    if (hi !== elevHi) { elevHi = hi; root.SetHasClass("HudppSelfHigh", hi); }\n'
    '    if (lo !== elevLo) { elevLo = lo; root.SetHasClass("HudppSelfLow", lo); }\n'
    '    if (mid !== elevMid) { elevMid = mid; root.SetHasClass("HudppSelfMid", mid); }\n'
    "  }\n"
    "\n"
    "  function elevScan() {\n"
    '    if (!ok(elevMap)) elevMap = find("hud_minimap");\n'
    "    if (!ok(elevMap)) return;\n"
    "    if (elevMapHooked !== elevMap) {\n"
    "      elevMapHooked = elevMap;\n"
    '      try { $.RegisterEventHandler("StyleClassesChanged", elevMap, syncSelfElev); } catch (e) {}\n'
    "    }\n"
    '    var icons = elevMap.FindChildrenWithClassTraverse("player") || [];\n'
    "    var seenIcons = 0;\n"
    "    for (var i = 0; i < icons.length; i++) {\n"
    "      var icon = icons[i];\n"
    '      if (!icon.BHasClass("map_button")) continue;\n'
    '      if (icon.BHasClass("localplayer")) {\n'
    "        elevSelf = icon;\n"
    "        if (elevSelfHooked !== icon) {\n"
    "          elevSelfHooked = icon;\n"
    '          try { $.RegisterEventHandler("StyleClassesChanged", icon, syncSelfElev); } catch (e) {}\n'
    "        }\n"
    "      } else {\n"
    "        seenIcons++;\n"
    '        make("Panel", icon, "HudppMapElev");\n'
    "      }\n"
    "    }\n"
    "    syncSelfElev();\n"
    "    elevScanMs = now() + (seenIcons >= 10 && ok(elevSelf) ? 30000 : 5000);\n"
    "  }\n"
    "\n"
    "  function elevTick() {\n"
    '    if (hideout || !root.BHasClass("HudppMapElev")) {\n'
    '      if (elevHi) { elevHi = false; root.SetHasClass("HudppSelfHigh", false); }\n'
    '      if (elevLo) { elevLo = false; root.SetHasClass("HudppSelfLow", false); }\n'
    '      if (elevMid) { elevMid = false; root.SetHasClass("HudppSelfMid", false); }\n'
    "      return;\n"
    "    }\n"
    "    if (!ok(elevMap) || !ok(elevSelf) || now() >= elevScanMs) elevScan();\n"
    "  }\n"
    "\n"
    "  var EVENTS = ["
)


def _fmt_scale(value: float) -> str:
    return f"{value:.3f}".rstrip("0").rstrip(".")


def _build_minimap_icon_css(include_clean_scoreboard: bool) -> str:
    rules = ["\n"]
    for pct in range(60, 170, 10):
        if pct == 100:
            continue
        scale = pct / 100.0
        cls = f"HudppMI{pct}"
        rules.append(
            f".HudppHud.{cls} #hud_minimap .map_button.player {{ pre-transform-scale2d: {_fmt_scale(scale)}; }}\n"
            f".HudppHud.{cls} .useZoomedMinimap #hud_minimap .map_button.player {{ pre-transform-scale2d: {_fmt_scale(0.3 * scale)}; }}\n"
            f".HudppHud.{cls} .useZoomedMinimap #hud_minimap.zoomLevel9 .map_button.player,\n"
            f".HudppHud.{cls} .useZoomedMinimap #hud_minimap.zoomLevel10 .map_button.player,\n"
            f".HudppHud.{cls} .useZoomedMinimap #hud_minimap.zoomLevel11 .map_button.player {{ pre-transform-scale2d: {_fmt_scale(0.2 * scale)}; }}\n"
            f".HudppHud.{cls} .useZoomedMinimap .gScoreboardOpen #hud_minimap .map_button.player {{ pre-transform-scale2d: {_fmt_scale(scale)}; }}\n"
        )
        if include_clean_scoreboard:
            rules.append(
                f".HudppHud.HudppCleanMM.{cls} .gScoreboardOpen #hud_minimap .map_button.player,\n"
                f".HudppHud.HudppCleanMM.{cls}.gScoreboardOpen #hud_minimap .map_button.player {{ pre-transform-scale2d: {_fmt_scale(1.3 * scale)}; }}\n"
                f".HudppHud.HudppCleanMM.{cls} .gScoreboardOpen #hud_minimap .map_button.player.enlarge_entry,\n"
                f".HudppHud.HudppCleanMM.{cls}.gScoreboardOpen #hud_minimap .map_button.player.enlarge_entry {{ pre-transform-scale2d: {_fmt_scale(1.5 * scale)}; }}\n"
            )
    return "".join(rules)


_MM_ELEV_CSS_RULE = (
    "\n"
    "#HudppMapElev { visibility: collapse; width: 10px; height: 10px; horizontal-align: left; vertical-align: top; background-size: 100% 100%; background-repeat: no-repeat; background-position: center; z-index: 43; }\n"
    ".HudppHud.HudppMapElev #hud_minimap.invert_map .map_button.player #HudppMapElev { horizontal-align: right; vertical-align: bottom; }\n"
    ".HudppHud.HudppMapElev.HudppSelfMid #hud_minimap .map_button.player.arrowUp #HudppMapElev,\n"
    '.HudppHud.HudppMapElev.HudppSelfLow #hud_minimap .map_button.player #HudppMapElev { visibility: visible; background-image: url("s2r://panorama/images/icons/carat_up.vsvg"); wash-color: #63FF8D; }\n'
    ".HudppHud.HudppMapElev.HudppSelfMid #hud_minimap .map_button.player.arrowDown #HudppMapElev,\n"
    '.HudppHud.HudppMapElev.HudppSelfHigh #hud_minimap .map_button.player #HudppMapElev { visibility: visible; background-image: url("s2r://panorama/images/icons/carat_down.vsvg"); wash-color: #FFAA33; }\n'
    ".HudppHud.HudppMapElev.HudppSelfLow #hud_minimap .map_button.player.arrowDown #HudppMapElev,\n"
    ".HudppHud.HudppMapElev.HudppSelfHigh #hud_minimap .map_button.player.arrowUp #HudppMapElev,\n"
    ".HudppHud.HudppMapElev.HudppSelfMid #hud_minimap .map_button.player.arrowUp.PlayerDead #HudppMapElev,\n"
    ".HudppHud.HudppMapElev.HudppSelfMid #hud_minimap .map_button.player.arrowDown.PlayerDead #HudppMapElev,\n"
    ".HudppHud.HudppMapElev.HudppSelfLow #hud_minimap .map_button.player.PlayerDead #HudppMapElev,\n"
    ".HudppHud.HudppMapElev.HudppSelfHigh #hud_minimap .map_button.player.PlayerDead #HudppMapElev { visibility: collapse; }\n"
    ".HudppHud.HudppCleanMM.HudppMapElev #minimap_persp #hud_minimap .map_button.player.enemy,\n"
    ".HudppHud.HudppCleanMM.HudppMapElev #minimap_persp #hud_minimap .map_button.player.enemy.active,\n"
    ".HudppHud.HudppCleanMM.HudppMapElev #minimap_persp #hud_minimap .map_button.player.enemy.arrowUp,\n"
    ".HudppHud.HudppCleanMM.HudppMapElev #minimap_persp #hud_minimap .map_button.player.enemy.arrowDown,\n"
    ".HudppHud.HudppCleanMM.HudppMapElev .gScoreboardOpen #hud_minimap .map_button.player,\n"
    ".HudppHud.HudppCleanMM.HudppMapElev.gScoreboardOpen #hud_minimap .map_button.player { border-radius: 0px; overflow: noclip; clip: none; }\n"
)


def _replace_once(text: str, anchor: str, replacement: str, marker: str, label: str) -> str:
    if marker in text:
        return text
    count = text.count(anchor)
    if count != 1:
        raise VpkPatchError(f"Expected 1 occurrence of {label} anchor {anchor!r}, found {count}")
    return text.replace(anchor, replacement, 1)


def _patch_settings_js(raw_bytes: bytes) -> bytes:
    try:
        js = vrf.read_vjs(raw_bytes)
    except vrf.VrfError as err:
        raise VpkPatchError(f"{_SETTINGS_PATH}: {err}") from err

    js = _replace_once(
        js,
        "gaugesOff: false,",
        "gaugesOff: false, noZiplineBuff: false,",
        "noZiplineBuff:",
        "DEFAULTS gaugesOff",
    )
    js = _replace_once(
        js,
        "noZiplineBuff: false,",
        "noZiplineBuff: false, mmIcon: 100, mmElev: false,",
        "mmIcon:",
        "DEFAULTS mmIcon",
    )
    js = _replace_once(
        js,
        'gaugesOff: "HudppNoGauges",',
        'gaugesOff: "HudppNoGauges", noZiplineBuff: "HudppNoZiplineBuff",',
        '"HudppNoZiplineBuff"',
        "TOGGLES gaugesOff",
    )
    js = _replace_once(
        js,
        'noZiplineBuff: "HudppNoZiplineBuff",',
        'noZiplineBuff: "HudppNoZiplineBuff", mmElev: "HudppMapElev",',
        '"HudppMapElev"',
        "TOGGLES mmElev",
    )
    js = _replace_once(
        js,
        'mmSize: { min: 60, max: 140, step: 5, cls: "HudppMS" },',
        'mmSize: { min: 60, max: 140, step: 5, cls: "HudppMS" }, mmIcon: { min: 60, max: 160, step: 10, cls: "HudppMI" },',
        '"HudppMI"',
        "STEPS mmSize",
    )
    return vrf.write_vjs(raw_bytes, js)


def _patch_menu_js(raw_bytes: bytes) -> bytes:
    try:
        js = vrf.read_vjs(raw_bytes)
    except vrf.VrfError as err:
        raise VpkPatchError(f"{_MENU_PATH}: {err}") from err

    js = _replace_once(
        js,
        '"gaugesOff"];',
        '"gaugesOff", "noZiplineBuff"];',
        '"noZiplineBuff"',
        "FEATURES gaugesOff",
    )
    js = _replace_once(
        js,
        '{ key: "gaugesOff", section: "Stats", title: "Hide Stats Always", desc: "Never shows the stat gauges on the left, not even in the shop or on the scoreboard." }',
        '{ key: "gaugesOff", section: "Stats", title: "Hide Stats Always", desc: "Never shows the stat gauges on the left, not even in the shop or on the scoreboard." },\n    { key: "noZiplineBuff", section: "Enhanced", title: "Hide Zipline Boost Buff", desc: "Hides the Zipline Boost buff duration indicator." }',
        'key: "noZiplineBuff"',
        "TOGGLES gaugesOff row",
    )
    js = _replace_once(
        js,
        '{ key: "mmSize", title: "Size", fmt: function (v) { return v + "%"; } },',
        '{ key: "mmSize", title: "Size", fmt: function (v) { return v + "%"; } },\n    { key: "mmIcon", title: "Hero Icon Size", fmt: function (v) { return v + "%"; } },',
        'key: "mmIcon"',
        "STEPPERS mmSize row",
    )
    js = _replace_once(
        js,
        'var MAP_ULT = { key: "mmUlt", title: "Ult Status", desc: "A dot on the minimap icons of the other heroes: white when their ult is ready, black when it is not." };',
        'var MAP_ULT = { key: "mmUlt", title: "Ult Status", desc: "A dot on the minimap icons of the other heroes: white when their ult is ready, black when it is not." };\n  var MAP_ELEV = { key: "mmElev", title: "Relative Elevation", desc: "Shows a green up arrow or orange down arrow on other heroes when they are higher or lower than you, and hides it on your level." };',
        'key: "mmElev"',
        "MAP_ULT definition",
    )
    js = _replace_once(
        js,
        "TOGGLES.concat([RINGS, MAP_ULT]).forEach(",
        "TOGGLES.concat([RINGS, MAP_ULT, MAP_ELEV]).forEach(",
        "MAP_ULT, MAP_ELEV",
        "TOGGLES.concat register",
    )
    js = _replace_once(
        js,
        "toggleRow(sec, MAP_ULT);",
        "toggleRow(sec, MAP_ULT);\n    toggleRow(sec, MAP_ELEV);",
        "toggleRow(sec, MAP_ELEV)",
        "minimapTab MAP_ULT row",
    )
    return vrf.write_vjs(raw_bytes, js)


def _patch_clean_minimap_js(raw_bytes: bytes) -> bytes:
    try:
        js = vrf.read_vjs(raw_bytes)
    except vrf.VrfError as err:
        raise VpkPatchError(f"{_MINIMAP_JS_PATH}: {err}") from err

    js = _replace_once(
        js,
        "    ringTick();",
        "    ringTick();\n    elevTick();",
        "elevTick();",
        "secondTick ringTick",
    )
    js = _replace_once(
        js,
        "  var EVENTS = [",
        _MINIMAP_ELEV_JS,
        '"HudppMapElev"',
        "clean_minimap EVENTS",
    )
    return vrf.write_vjs(raw_bytes, js)


def _append_css_rule(entries: dict[str, bytes], path: str, marker: str, rule: str) -> None:
    if path not in entries:
        raise VpkPatchError(f"Missing expected HUD++ stylesheet {path!r}")
    try:
        css = vrf.read_vcss(entries[path])
    except vrf.VrfError as err:
        raise VpkPatchError(f"{path}: {err}") from err
    if marker not in css:
        css = css + rule
    entries[path] = vrf.write_vcss(entries[path], css)


def transform(entries: dict[str, bytes]) -> dict[str, bytes]:
    """Apply HUD++ Enhanced toggles and styles without runtime overhead."""
    for req_path in (_SETTINGS_PATH, _MENU_PATH, _MINIMAP_JS_PATH):
        if req_path not in entries:
            raise VpkPatchError(f"Missing expected HUD++ script {req_path!r}")

    entries[_SETTINGS_PATH] = _patch_settings_js(entries[_SETTINGS_PATH])
    entries[_MENU_PATH] = _patch_menu_js(entries[_MENU_PATH])
    entries[_MINIMAP_JS_PATH] = _patch_clean_minimap_js(entries[_MINIMAP_JS_PATH])

    _append_css_rule(entries, _STATUS_CSS_PATH, "HudppNoZiplineBuff", _STATUS_CSS_RULE)
    _append_css_rule(entries, _RATE_CSS_PATH, "HudppNoZiplineBuff", _RATE_CSS_RULE)
    _append_css_rule(entries, _OLDBARS_CSS_PATH, "HudppNoZiplineBuff", _OLDBARS_CSS_RULE)

    _append_css_rule(entries, _HUD_MM_CSS_PATH, "HudppMI60", _build_minimap_icon_css(False))
    _append_css_rule(entries, _CLEAN_MM_CSS_PATH, "HudppMI60", _build_minimap_icon_css(True))
    _append_css_rule(entries, _HUD_MM_CSS_PATH, "#HudppMapElev", _MM_ELEV_CSS_RULE)
    _append_css_rule(entries, _CLEAN_MM_CSS_PATH, "#HudppMapElev", _MM_ELEV_CSS_RULE)
    return entries
