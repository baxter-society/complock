# CompLock Pak Patching (`patches/`)

## Side-by-Side Enhanced HUD++ (`patches/hud_enhanced/`)

When `patches/hud_enhanced/patch.py` is present, `scripts/sync_complock.py` keeps all upstream `pack-data.json` and `hud*.z` files **byte-for-byte untouched** while building side-by-side `hud*_enhanced.<sha10>.z` variants and writing `data/enhanced.json` (served at `/enhanced.json`).

## In-Place Pak Patching (`patches/<pak_name>/`)

To patch an upstream pak in place, create `patches/<pak_name>/` matching a key in `pack-data.json`'s `files` object (for example `patches/hpbars.vpk/`):

- `overlay/<internal_vpk_path>`: Files placed here overwrite or add entries inside the unpacked Source 2 VPK (e.g., `patches/hpbars.vpk/overlay/panorama/styles/unit_status_v2.vcss_c`).
- `remove.txt`: One internal VPK path per line to delete (`#` comments and blank lines ignored).
- `patch.py`: Optional Python script defining `def transform(entries: dict[str, bytes]) -> dict[str, bytes] | None:` to mutate entry bytes or filenames programmatically.

When any active patch is present, `sync_complock.py` automatically:
1. Unpacks the upstream `.z` piece(s) and verifies internal entry CRCs.
2. Applies `remove.txt`, `overlay/`, and `patch.py`.
3. Rebuilds a valid Source 2 VPK v2 (including the 48-byte MD5 footer).
4. Raw-deflates and splits pieces if needed, recomputes `size`, `csize`, `crc`, full `sha256`, and the `<sha10>` filename prefix, updates `pack-data.json` + `pack-data.mirror.json`, omits the upstream `pack-data.json.sig` (since it no longer matches mutated JSON), and re-verifies every piece before publishing.
