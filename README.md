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
| `GET /complock/pack-data.json` | Direct signed `pack-data.json` from `/docs/pack/pack-data.json` |
| `GET /complock/pack-data.json.sig` | Upstream Base64 detached Ed25519 signature over exact `pack-data.json` bytes (omitted when in-place pak patches mutate `pack-data.json`) |
| `GET /complock/public-key.txt` | Pinned upstream Base64 Ed25519 public key |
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
| `data/pack-data.json` | Exact raw JSON fetched from `https://deadlockconfig.com/docs/pack/pack-data.json` (verified via Ed25519 before parsing) |
| `data/pack-data.json.sig` | Detached Base64 Ed25519 signature from `/docs/pack/pack-data.json.sig` (omitted if in-place pak patches are active) |
| `data/public-key.txt` | Pinned upstream Base64 Ed25519 public key |
| `data/pack-data.mirror.json` | Rebuilt `pack-data` JSON with `/dl/pack/*.z` URLs rewritten to this repository's immutable GitHub Release URLs |
| `data/options.json` | `pack-data` without `gameinfo` (formatted cleanly for git diffs) |
| `data/gameinfo.gi` | Extracted CompLock `gameinfo.gi` |
| `data/meta.json` | Compact summary (`schema`, `game`, `revision`, `fetched`, `source`, `source_sha256`, `mirror_repo`, `release_tag`) |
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

Before committing or publishing any update, `scripts/sync_complock.py` verifies:
1. Detached Base64 Ed25519 signature (`/docs/pack/pack-data.json.sig`) against exact response bytes of `/docs/pack/pack-data.json` using the pinned public key before parsing (re-fetching both once after 5 minutes if CDN cache skew breaks verification).
2. Monotonic positive integer `revision` (rejects older revisions and keeps the last verified copy on any failure).
3. For every `.z` part: exact compressed byte length (`csize`), raw Deflate decompression (`wbits = -15`) across single or concatenated split pieces, Source 2 VPK magic header (`0x34 0x12 0xAA 0x55`), exact uncompressed byte length (`size`), exact `CRC32`, full 64-char uncompressed `sha256`, and `.z` URL hash prefix.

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
