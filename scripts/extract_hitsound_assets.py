#!/usr/bin/env python3
"""Extract bundled hitsound presets and Source 2 templates for on-demand serving."""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any

_TPL_RE = re.compile(r"const\s+TPL\s*=\s*(\{.*?\})\s*;", re.MULTILINE)
_BUNDLED_RE = re.compile(r"const\s+BUNDLED\s*=\s*(\[.*?\])\s*;", re.MULTILINE)
RATE = 44100


def slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-")
    if not slug:
        raise ValueError(f"Empty slug for preset name {name!r}")
    return slug


def extract_hitsound_assets(repo_dir: Path) -> dict[str, Any]:
    html_path = repo_dir / "site" / "docs" / "hitsound" / "index.html"
    if not html_path.is_file():
        raise FileNotFoundError(f"Missing mirrored hitsound page: {html_path}")

    html = html_path.read_text(encoding="utf-8")
    tpl_match = _TPL_RE.search(html)
    bundled_match = _BUNDLED_RE.search(html)
    if not tpl_match or not bundled_match:
        raise ValueError("Could not locate TPL or BUNDLED constants in hitsound/index.html")

    tpl = json.loads(tpl_match.group(1))
    bundled = json.loads(bundled_match.group(1))

    out_dir = repo_dir / "data" / "hitsound"
    presets_dir = out_dir / "presets"
    presets_dir.mkdir(parents=True, exist_ok=True)

    (out_dir / "templates.json").write_text(
        json.dumps(tpl, separators=(",", ":")) + "\n", encoding="utf-8"
    )

    manifest: list[dict[str, Any]] = []
    seen_slugs: set[str] = set()
    for item in bundled:
        name = str(item["name"])
        slug = slugify(name)
        if slug in seen_slugs:
            raise ValueError(f"Duplicate preset slug {slug!r}")
        seen_slugs.add(slug)

        pcm_bytes = base64.b64decode(item["pcm16"], validate=True)
        if len(pcm_bytes) % 2 != 0 or not pcm_bytes:
            raise ValueError(f"Invalid PCM16 length for {name!r}: {len(pcm_bytes)}")
        samples = len(pcm_bytes) // 2
        duration_ms = round(samples / RATE * 1000)
        digest = hashlib.sha256(pcm_bytes).hexdigest().lower()

        pcm_path = presets_dir / f"{slug}.pcm"
        if not pcm_path.is_file() or pcm_path.read_bytes() != pcm_bytes:
            pcm_path.write_bytes(pcm_bytes)

        manifest.append(
            {
                "id": slug,
                "name": name,
                "file": f"/hitsound/presets/{slug}.pcm",
                "bytes": len(pcm_bytes),
                "durationMs": duration_ms,
                "sha256": digest,
            }
        )

    (out_dir / "presets.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )
    return {
        "presets_count": len(manifest),
        "total_pcm_bytes": sum(p["bytes"] for p in manifest),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="extract_hitsound_assets.py")
    parser.add_argument("--repo-dir", default=".")
    args = parser.parse_args(argv)
    try:
        res = extract_hitsound_assets(Path(args.repo_dir).resolve())
    except (OSError, ValueError, json.JSONDecodeError) as err:
        print(f"error: {err}", file=sys.stderr)
        return 1
    print(json.dumps(res, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
