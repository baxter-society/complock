# complock-mirror

Automated archival mirror of **[deadlockconfig.com](https://deadlockconfig.com/)** (CompLock by **HoppCX** and **jcStani**), preserving pack metadata, engine settings (`gameinfo.gi`), verified `.z` pak binaries, and the static site/builders with full git and release history.

## Attribution

All CompLock mods, `gameinfo.gi` ConVars, benchmarks, CVAR index, HP Bar Builder, and Hitsound Builder are created and maintained by **HoppCX** and **jcStani** at [deadlockconfig.com](https://deadlockconfig.com/). This repository exists solely as a verifiable backup mirror.

## Repository Layout

| Path | Contents |
|---|---|
| `data/pack-data.json` | Exact raw `<script id="pack-data">` JSON extracted from `https://deadlockconfig.com/` |
| `data/pack-data.mirror.json` | Rebuilt `pack-data` JSON with `/dl/pack/*.z` URLs rewritten to this repository's immutable GitHub Release URLs |
| `data/options.json` | `pack-data` without `gameinfo` (formatted cleanly for git diffs) |
| `data/gameinfo.gi` | Extracted CompLock `gameinfo.gi` |
| `data/meta.json` | Compact summary (`schema`, `game`, `fetched`, `source`, `source_sha256`, `mirror_repo`, `release_tag`) |
| `data/manifest.json` | Full inventory of verified `.z` parts (compressed + uncompressed SHA-256, CRC32, sizes) and mirrored site tree hash |
| `data/SHA256SUMS` | Sorted SHA-256 checksums for all `data/` files and `.z` pieces |
| `site/` | Static mirror of `https://deadlockconfig.com/` (home, `/docs/*` pages, `/docs/hpbars/` 3D scene & base VPK, `/docs/hitsound/`, CSS/JS/fonts, and preview media) |
| `scripts/sync_complock.py` | Zero-dependency Python 3 sync & verification script |

## Storage & Release Model

- **Git history (`data/` + `site/`):** Tracks JSON, `gameinfo.gi`, manifests, HTML/CSS/JS, fonts, and preview media (~14 MB total). Cloudflare `cfemail` obfuscation tokens are normalized deterministically so unchanged pages never produce noisy diffs.
- **Immutable GitHub Releases (`packs-b<game>-<parts_sha8>`):** Stores all verified `.z` pak binaries (~124 MB) alongside `pack-data.json`, `pack-data.mirror.json`, `meta.json`, `manifest.json`, and `SHA256SUMS`. A new release is created only when the underlying `.z` parts change, keeping every historical binary snapshot intact.

## Consuming the Mirror

- **Pack metadata (upstream-identical):** `https://raw.githubusercontent.com/luxus/complock-mirror/main/data/pack-data.json`
- **Pack metadata (mirror-rewritten URLs):** `https://raw.githubusercontent.com/luxus/complock-mirror/main/data/pack-data.mirror.json`
- **Engine settings (`gameinfo.gi`):** `https://raw.githubusercontent.com/luxus/complock-mirror/main/data/gameinfo.gi`
- **Release binaries:** `https://github.com/luxus/complock-mirror/releases/download/<release_tag>/<piece_filename>`

## Verification Guarantees

Before committing or publishing any update, `scripts/sync_complock.py` verifies every `.z` part against:
1. Exact compressed byte length (`csize`).
2. Raw Deflate decompression (`wbits = -15`) across single or split pieces.
3. Source 2 VPK magic header (`0x34 0x12 0xAA 0x55`).
4. Exact uncompressed byte length (`size`).
5. Exact `CRC32`.
6. Uncompressed SHA-256 prefix matching the `.z` URL hash token.

## Local Usage

```sh
# Sync live site + verify .z parts into .work/parts
python3 scripts/sync_complock.py sync --repo-dir . --parts-dir .work/parts --mirror-repo luxus/complock-mirror

# Verify repository data/ + site/ (and .z parts if --parts-dir is supplied)
python3 scripts/sync_complock.py verify --repo-dir . --parts-dir .work/parts

# Run unit tests
python3 -m unittest discover -s scripts -p 'test_*.py' -v
```
