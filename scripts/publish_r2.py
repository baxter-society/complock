#!/usr/bin/env python3
"""Publish mirrored CompLock data, preview media, and `.z` parts to Cloudflare R2."""

from __future__ import annotations

import argparse
import concurrent.futures
import mimetypes
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SHORT_CACHE = "public, max-age=300"
IMMUTABLE_CACHE = "public, max-age=31536000, immutable"

_EXTRA_MIME = {
    ".webp": "image/webp",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".json": "application/json; charset=utf-8",
    ".gi": "text/plain; charset=utf-8",
    ".z": "application/octet-stream",
    ".bin": "application/octet-stream",
    ".vpk": "application/octet-stream",
}


class PublishError(Exception):
    """Raised when R2 publishing fails."""


def find_wrangler(repo_dir: Path) -> list[str]:
    local_bin = repo_dir / "worker" / "node_modules" / ".bin" / "wrangler"
    if local_bin.is_file():
        return [str(local_bin)]
    global_bin = shutil.which("wrangler")
    if global_bin:
        return [global_bin]
    return ["npx", "--yes", "wrangler"]


def guess_content_type(path: Path) -> str:
    if path.name == "SHA256SUMS":
        return "text/plain; charset=utf-8"
    ext = path.suffix.lower()
    if ext in _EXTRA_MIME:
        return _EXTRA_MIME[ext]
    guessed, _ = mimetypes.guess_type(path.name)
    return guessed or "application/octet-stream"


def build_dropin_index_html(pack_data_bytes: bytes) -> bytes:
    pack_text = pack_data_bytes.decode("utf-8")
    if "</script" in pack_text.lower():
        raise PublishError("pack-data.json unexpectedly contains </script")
    html_text = (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        "<title>CompLock Mirror</title></head><body>"
        f'<script id="pack-data" type="application/json">{pack_text}</script>'
        "</body></html>\n"
    )
    return html_text.encode("utf-8")


def upload_one(
    wrangler_cmd: list[str],
    bucket: str,
    r2_key: str,
    local_path: Path,
    content_type: str,
    cache_control: str,
) -> str:
    cmd = [
        *wrangler_cmd,
        "r2",
        "object",
        "put",
        f"{bucket}/{r2_key}",
        "--file",
        str(local_path),
        "--content-type",
        content_type,
        "--cache-control",
        cache_control,
        "--remote",
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        msg = proc.stderr.strip() or proc.stdout.strip() or f"exit {proc.returncode}"
        raise PublishError(f"Failed uploading {r2_key}: {msg}")
    return r2_key


def publish_r2(
    *,
    repo_dir: Path,
    bucket: str,
    parts_dir: Path | None,
    include_media: bool,
    include_hpbars: bool = True,
    include_hitsound: bool = True,
    workers: int,
) -> dict[str, int]:
    data_dir = repo_dir / "data"
    pack_path = data_dir / "pack-data.json"
    if not pack_path.is_file():
        raise PublishError(f"Missing {pack_path}")

    wrangler_cmd = find_wrangler(repo_dir)
    # Upload immutable binary/static assets before mutable manifests (`index.html`,
    # `data/*.json`) so live readers never observe pointers to un-uploaded `.z` parts.
    asset_tasks: list[tuple[str, Path, str, str]] = []
    manifest_tasks: list[tuple[str, Path, str, str]] = []

    with tempfile.TemporaryDirectory() as tmp:
        tmp_index = Path(tmp) / "index.html"
        tmp_index.write_bytes(build_dropin_index_html(pack_path.read_bytes()))
        manifest_tasks.append(("index.html", tmp_index, "text/html; charset=utf-8", SHORT_CACHE))

        for name in [
            "pack-data.json",
            "pack-data.mirror.json",
            "options.json",
            "gameinfo.gi",
            "meta.json",
            "manifest.json",
            "SHA256SUMS",
        ]:
            fpath = data_dir / name
            if not fpath.is_file():
                raise PublishError(f"Missing required data file: {fpath}")
            manifest_tasks.append((f"data/{name}", fpath, guess_content_type(fpath), SHORT_CACHE))

        enhanced_path = data_dir / "enhanced.json"
        if enhanced_path.is_file():
            manifest_tasks.append(
                (
                    "data/enhanced.json",
                    enhanced_path,
                    guess_content_type(enhanced_path),
                    SHORT_CACHE,
                )
            )

        hitsound_count = 0
        if include_hitsound:
            hitsound_dir = data_dir / "hitsound"
            for hs_name in ["presets.json", "templates.json"]:
                hs_file = hitsound_dir / hs_name
                if hs_file.is_file():
                    manifest_tasks.append(
                        (
                            f"hitsound/{hs_name}",
                            hs_file,
                            "application/json; charset=utf-8",
                            SHORT_CACHE,
                        )
                    )
                    hitsound_count += 1
            hs_presets_dir = hitsound_dir / "presets"
            if hs_presets_dir.is_dir():
                for pcm_file in sorted(hs_presets_dir.glob("*.pcm")):
                    if pcm_file.is_file():
                        asset_tasks.append(
                            (
                                f"hitsound/presets/{pcm_file.name}",
                                pcm_file,
                                "application/octet-stream",
                                IMMUTABLE_CACHE,
                            )
                        )
                        hitsound_count += 1

        hpbars_count = 0
        if include_hpbars:
            base_vpk = repo_dir / "site" / "dl" / "game" / "citadel" / "addons" / "hpbars.vpk"
            if base_vpk.is_file():
                asset_tasks.append(
                    ("hpbars/base.vpk", base_vpk, "application/octet-stream", SHORT_CACHE)
                )
                hpbars_count += 1
            scene_dir = repo_dir / "site" / "docs" / "hpbars" / "scene"
            if scene_dir.is_dir():
                for fpath in sorted(scene_dir.iterdir()):
                    if fpath.is_file():
                        asset_tasks.append(
                            (
                                f"hpbars/scene/{fpath.name}",
                                fpath,
                                guess_content_type(fpath),
                                IMMUTABLE_CACHE,
                            )
                        )
                        hpbars_count += 1

        media_count = 0
        if include_media:
            img_dir = repo_dir / "site" / "docs" / "img"
            if img_dir.is_dir():
                for fpath in sorted(img_dir.rglob("*")):
                    if fpath.is_file():
                        rel = fpath.relative_to(img_dir).as_posix()
                        asset_tasks.append(
                            (f"docs/img/{rel}", fpath, guess_content_type(fpath), IMMUTABLE_CACHE)
                        )
                        media_count += 1

        parts_count = 0
        if parts_dir is not None and parts_dir.is_dir():
            for fpath in sorted(parts_dir.glob("*.z")):
                if fpath.is_file():
                    asset_tasks.append(
                        (
                            f"dl/pack/{fpath.name}",
                            fpath,
                            "application/octet-stream",
                            IMMUTABLE_CACHE,
                        )
                    )
                    parts_count += 1

        uploaded = 0
        max_workers = max(1, workers)
        with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
            for phase in (asset_tasks, manifest_tasks):
                futs = [
                    pool.submit(upload_one, wrangler_cmd, bucket, key, path, ct, cc)
                    for key, path, ct, cc in phase
                ]
                for fut in concurrent.futures.as_completed(futs):
                    fut.result()
                    uploaded += 1

    return {
        "uploaded": uploaded,
        "media_count": media_count,
        "parts_count": parts_count,
        "hitsound_count": hitsound_count,
        "hpbars_count": hpbars_count,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="publish_r2.py")
    parser.add_argument("--repo-dir", default=".")
    parser.add_argument("--bucket", default="complock-mirror")
    parser.add_argument("--parts-dir")
    parser.add_argument("--no-media", action="store_true")
    parser.add_argument("--no-hpbars", action="store_true")
    parser.add_argument("--no-hitsound", action="store_true")
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args(argv)

    try:
        res = publish_r2(
            repo_dir=Path(args.repo_dir).resolve(),
            bucket=args.bucket,
            parts_dir=Path(args.parts_dir).resolve() if args.parts_dir else None,
            include_media=not args.no_media,
            include_hpbars=not args.no_hpbars,
            include_hitsound=not args.no_hitsound,
            workers=args.workers,
        )
    except (PublishError, OSError, UnicodeDecodeError) as err:
        print(f"error: {err}", file=sys.stderr)
        return 1

    import json

    print(json.dumps(res, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
