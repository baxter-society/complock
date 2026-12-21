#!/usr/bin/env python3
"""Assemble the static GitHub Pages bundle for baxter-society/complock."""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

REQUIRED_DATA_FILES = (
    "pack-data.json",
    "pack-data.mirror.json",
    "public-key.txt",
    "options.json",
    "gameinfo.gi",
    "meta.json",
    "manifest.json",
    "SHA256SUMS",
)


class PagesBuildError(Exception):
    """Raised when staging the GitHub Pages site fails."""


def build_index_html(pack_data_bytes: bytes) -> bytes:
    pack_text = pack_data_bytes.decode("utf-8")
    if "</script" in pack_text.lower():
        raise PagesBuildError("pack-data.json unexpectedly contains </script")
    html_text = (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        "<title>CompLock Mirror</title></head><body>"
        "<h1>CompLock Mirror</h1>"
        "<p>Automated archival mirror of "
        '<a href="https://deadlockconfig.com/">deadlockconfig.com</a> '
        'maintained at <a href="https://github.com/baxter-society/complock">baxter-society/complock</a>.</p>'
        "<ul>"
        '<li><a href="hpbars/">HP Bar Builder</a></li>'
        '<li><a href="hitsound/">Hitsound Builder</a></li>'
        '<li><a href="meta.json">meta.json</a></li>'
        '<li><a href="pack-data.json">pack-data.json</a></li>'
        '<li><a href="pack-data.json.sig">pack-data.json.sig</a></li>'
        '<li><a href="public-key.txt">public-key.txt</a></li>'
        '<li><a href="pack-data.mirror.json">pack-data.mirror.json</a></li>'
        '<li><a href="enhanced.json">enhanced.json</a></li>'
        '<li><a href="manifest.json">manifest.json</a></li>'
        "</ul>"
        f'<script id="pack-data" type="application/json">{pack_text}</script>'
        "</body></html>\n"
    )
    return html_text.encode("utf-8")


def _copy_file(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)


def _copy_tree_files(src_dir: Path, dst_dir: Path) -> int:
    count = 0
    if not src_dir.is_dir():
        return 0
    for fpath in sorted(src_dir.rglob("*")):
        if fpath.is_file():
            rel = fpath.relative_to(src_dir)
            _copy_file(fpath, dst_dir / rel)
            count += 1
    return count


def build_pages(
    *,
    repo_dir: Path,
    out_dir: Path,
    web_dist: Path | None,
) -> dict[str, int]:
    data_dir = repo_dir / "data"
    pack_path = data_dir / "pack-data.json"
    if not pack_path.is_file():
        raise PagesBuildError(f"Missing {pack_path}")

    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    (out_dir / ".nojekyll").write_text("", encoding="utf-8")
    (out_dir / "index.html").write_bytes(build_index_html(pack_path.read_bytes()))

    data_count = 0
    for name in REQUIRED_DATA_FILES:
        src = data_dir / name
        if not src.is_file():
            raise PagesBuildError(f"Missing required data file: {src}")
        _copy_file(src, out_dir / name)
        data_count += 1

    sig_src = data_dir / "pack-data.json.sig"
    if sig_src.is_file():
        _copy_file(sig_src, out_dir / "pack-data.json.sig")
        data_count += 1

    enhanced_src = data_dir / "enhanced.json"
    if enhanced_src.is_file():
        _copy_file(enhanced_src, out_dir / "enhanced.json")
        data_count += 1

    web_count = 0
    if web_dist is not None:
        if not web_dist.is_dir():
            raise PagesBuildError(f"Missing built web dist directory: {web_dist}")
        web_count = _copy_tree_files(web_dist, out_dir)

    hitsound_count = 0
    hitsound_dir = data_dir / "hitsound"
    for name in ("presets.json", "templates.json"):
        src = hitsound_dir / name
        if src.is_file():
            _copy_file(src, out_dir / "hitsound" / name)
            hitsound_count += 1
    hitsound_count += _copy_tree_files(hitsound_dir / "presets", out_dir / "hitsound" / "presets")

    hpbars_count = 0
    base_vpk = repo_dir / "site" / "dl" / "game" / "citadel" / "addons" / "hpbars.vpk"
    if base_vpk.is_file():
        _copy_file(base_vpk, out_dir / "hpbars" / "base.vpk")
        hpbars_count += 1
    hpbars_count += _copy_tree_files(
        repo_dir / "site" / "docs" / "hpbars" / "scene",
        out_dir / "hpbars" / "scene",
    )

    media_count = _copy_tree_files(repo_dir / "site" / "docs" / "img", out_dir / "docs" / "img")

    return {
        "data_count": data_count,
        "web_count": web_count,
        "hitsound_count": hitsound_count,
        "hpbars_count": hpbars_count,
        "media_count": media_count,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="build_pages.py")
    parser.add_argument("--repo-dir", default=".")
    parser.add_argument("--out-dir", default="_site")
    parser.add_argument("--web-dist", default="web/dist")
    args = parser.parse_args(argv)

    repo_dir = Path(args.repo_dir).resolve()
    out_dir = Path(args.out_dir).resolve()
    web_dist = Path(args.web_dist).resolve() if args.web_dist else None
    try:
        res = build_pages(repo_dir=repo_dir, out_dir=out_dir, web_dist=web_dist)
    except (PagesBuildError, OSError, UnicodeDecodeError) as err:
        print(f"error: {err}", file=sys.stderr)
        return 1

    print(json.dumps(res, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
