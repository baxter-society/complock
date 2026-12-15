# complock

Automated archival mirror of **[deadlockconfig.com](https://deadlockconfig.com/)** (CompLock by **HoppCX** and **jcStani**), preserving pack metadata, engine settings (`gameinfo.gi`), verified `.z` pak binaries, and the static builders with full git and release history — served directly from **GitHub Pages + GitHub Releases** with a **Source 2 VPK v2 patching pipeline**.

## Attribution

All CompLock mods, `gameinfo.gi` ConVars, benchmarks, CVAR index, HP Bar Builder, and Hitsound Builder are created and maintained by **HoppCX** and **jcStani** at [deadlockconfig.com](https://deadlockconfig.com/). This repository exists solely as a verifiable backup mirror.

## Live Endpoints (GitHub Pages + GitHub Releases)

Live site: **`https://baxter-society.github.io/complock/`**

| Endpoint | Purpose |
|---|---|
| `GET /complock/` | Minimal HTML containing exact `<script id="pack-data" type="application/json">...</script>` |
| `GET /complock/meta.json` | Compact build/hash/release-tag metadata |
| `GET /complock/pack-data.json` | Direct raw `pack-data.json` (no HTML scraping needed) |
| `GET /complock/pack-data.mirror.json` | `pack-data` with part URLs rewritten to GitHub Releases |
| `GET /complock/options.json`, `/gameinfo.gi`, `/manifest.json`, `/enhanced.json`, `/SHA256SUMS` | Direct config, manifest, enhanced HUD++ catalog, and checksum endpoints |
| `GET /complock/hitsound/` | Svelte 5 + `@ui-sdk/svelte` Hitsound Builder web app (`Send to Shiv` bridge supported) |
| `GET /complock/hitsound/presets.json`, `/templates.json`, `/presets/<slug>.pcm` | On-demand hitsound presets & Source 2 `.vsnd_c`/`.vsndevts_c` templates |
| `GET /complock/hpbars/` | Svelte 5 + `@ui-sdk/svelte` HP Bar Builder web app (3D WebGL stage + direct part editing) |
| `GET /complock/hpbars/base.vpk`, `/hpbars/scene/<file>` | On-demand base `hpbars.vpk` and 3D Hideout scene meshes/textures |
| `GET /complock/docs/img/<path>` | Preview `.webp` / `.mp4` / `.webm` media |
| GitHub Releases `https://github.com/baxter-society/complock/releases/download/<tag>/<file>.z` | Immutable verified `.z` pak binaries (standard + enhanced HUD++) and fallback JSON metadata |

## Repository Layout

| Path | Contents |
|---|---|
| `data/pack-data.json` | Exact raw `<script id="pack-data">` JSON extracted from `https://deadlockconfig.com/` |
| `data/pack-data.mirror.json` | Rebuilt `pack-data` JSON with `/dl/pack/*.z` URLs rewritten to this repository's immutable GitHub Release URLs |
| `data/options.json` | `pack-data` without `gameinfo` (formatted cleanly for git diffs) |
| `data/gameinfo.gi` | Extracted CompLock `gameinfo.gi` |
| `data/meta.json` | Compact summary (`schema`, `game`, `fetched`, `source`, `source_sha256`, `mirror_repo`, `release_tag`) |
| `data/manifest.json` | Full inventory of verified `.z` parts (compressed + uncompressed SHA-256, CRC32, sizes) and mirrored site tree hash |
| `data/enhanced.json` | Enhanced HUD++ side-by-side catalog and checksums |
| `data/SHA256SUMS` | Sorted SHA-256 checksums for all `data/` files and `.z` pieces |
| `site/` | Static mirror of `https://deadlockconfig.com/` (home, `/docs/*` pages, `/docs/hpbars/` 3D scene & base VPK, `/docs/hitsound/`, CSS/JS/fonts, and preview media) |
| `patches/` | Optional Source 2 VPK v2 pak patching stage (`overlay/`, `remove.txt`, `patch.py` per pak — see `patches/README.md`) |
| `web/` | Svelte 5 + `@ui-sdk/svelte` multi-page builders (`/hitsound/` + `/hpbars/`) |
| `scripts/sync_complock.py` | Zero-dependency Python 3 sync & verification script |
| `scripts/extract_hitsound_assets.py` | Extracts hitsound presets (`*.pcm`) and Source 2 templates into `data/hitsound/` |
| `scripts/vpk_patch.py` | Pure Python 3 Source 2 VPK v2 reader, builder, splitter, and patch runner |
| `scripts/build_pages.py` | Stages the static GitHub Pages bundle (`_site/`) from `data/`, `site/`, and `web/dist/` |
| `scripts/check_parity.mjs` | Checks byte-for-byte parity of generated `.vpk`s, hitsound/hpbars assets, `data/`, `paks`, `enhanced`, and `_site/` against `deadlockconfig.com` |

## Pak Patching Pipeline (`patches/`)

By default (`patches/` contains only `README.md`), `sync_complock.py` preserves upstream `pack-data.json` and `.z` binaries byte-for-byte. When you want to customize or fix any pak later, add `patches/<pak_name>/` (`overlay/`, `remove.txt`, and/or `patch.py`) — `scripts/vpk_patch.py` will unpack the upstream VPK, apply your patches, rebuild a valid Source 2 VPK v2 (with 48-byte MD5 footer), raw-deflate/split it, and update `size`, `csize`, `crc`, and `<sha10>` URLs automatically. See [`patches/README.md`](patches/README.md) for details.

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
python3 scripts/sync_complock.py sync --repo-dir . --parts-dir .work/parts --mirror-repo baxter-society/complock

# Verify repository data/ + site/ (and .z parts if --parts-dir is supplied)
python3 scripts/sync_complock.py verify --repo-dir . --parts-dir .work/parts

# Run Python unit tests
python3 -m unittest discover -s scripts -p 'test_*.py' -v

# Check, test, and build the Svelte builders
cd web && npm run check && npm test && npm run build

# Stage the static GitHub Pages site locally into _site/
python3 scripts/build_pages.py --repo-dir . --web-dist web/dist --out-dir _site

# Check byte-for-byte parity against mirrored or live deadlockconfig.com + GitHub Releases
node scripts/check_parity.mjs
node scripts/check_parity.mjs --live --skip-large
node scripts/check_parity.mjs --parts-dir .work/parts --only paks,enhanced
node scripts/check_parity.mjs --only hpbars,hitsound,data,paks,enhanced,site
node scripts/check_parity.mjs --diff-vpk orig.vpk ours.vpk
```
