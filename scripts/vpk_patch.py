#!/usr/bin/env python3
"""Source 2 VPK v2 reader, builder, raw-deflate splitter, and pak patcher.

Used by `scripts/sync_complock.py` when `patches/` contains active pak
overlays, removals, or Python transforms. When no active patches exist,
`has_active_patches()` returns False and upstream pack data and `.z` pieces
remain byte-for-byte untouched.
"""

from __future__ import annotations

import copy
import hashlib
import importlib.util
import struct
import zlib
from collections import defaultdict
from pathlib import Path
from typing import Any

VPK_SIGNATURE = 0x55AA1234
VPK_VERSION = 2
VPK_HEADER_LEN = 28
VPK_INLINE_ARCHIVE = 0x7FFF
VPK_ENTRY_TERMINATOR = 0xFFFF
DEFAULT_MAX_PIECE_BYTES = 52 * 1024 * 1024
ENHANCED_HUD_DIR_NAME = "hud_enhanced"


class VpkPatchError(Exception):
    """Raised on malformed VPK data or invalid patch inputs."""


def _read_cstr(buf: bytes, pos: int) -> tuple[str, int]:
    try:
        end = buf.index(0, pos)
    except ValueError as err:
        raise VpkPatchError("Unterminated string in VPK directory tree") from err
    return buf[pos:end].decode("utf-8"), end + 1


def _split_vpk_path(rel_path: str) -> tuple[str, str, str]:
    clean = rel_path.replace("\\", "/").lstrip("/")
    if not clean or clean.endswith("/") or any(seg in ("", ".", "..") for seg in clean.split("/")):
        raise VpkPatchError(f"Invalid VPK entry path: {rel_path!r}")
    if "/" in clean:
        dir_part, filename = clean.rsplit("/", 1)
    else:
        dir_part, filename = " ", clean
    if "." in filename:
        stem, ext = filename.rsplit(".", 1)
        if not ext:
            ext = " "
    else:
        stem, ext = filename, " "
    return ext, dir_part, stem


def read_vpk(vpk_bytes: bytes) -> dict[str, bytes]:
    """Unpack an inline Source 2 VPK v1/v2 buffer into `{rel_path: data_bytes}`."""
    if len(vpk_bytes) < 12:
        raise VpkPatchError("VPK buffer shorter than header")
    sig, ver, tree_size = struct.unpack_from("<III", vpk_bytes, 0)
    if sig != VPK_SIGNATURE:
        raise VpkPatchError(f"Invalid VPK signature: {sig:#x}")
    if ver == 1:
        header_len = 12
        data_size = len(vpk_bytes) - header_len - tree_size
    elif ver == 2:
        header_len = VPK_HEADER_LEN
        if len(vpk_bytes) < header_len:
            raise VpkPatchError("VPK v2 buffer shorter than 28-byte header")
        _, _, _, data_size, _, _, _ = struct.unpack_from("<7I", vpk_bytes, 0)
    else:
        raise VpkPatchError(f"Unsupported VPK version: {ver}")

    tree_start = header_len
    tree_end = tree_start + tree_size
    data_start = tree_end
    if tree_end > len(vpk_bytes) or data_start + data_size > len(vpk_bytes):
        raise VpkPatchError("VPK directory/data bounds exceed buffer length")

    entries: dict[str, bytes] = {}
    pos = tree_start
    while pos < tree_end:
        ext, pos = _read_cstr(vpk_bytes, pos)
        if not ext:
            break
        while pos < tree_end:
            dir_part, pos = _read_cstr(vpk_bytes, pos)
            if not dir_part:
                break
            while pos < tree_end:
                name, pos = _read_cstr(vpk_bytes, pos)
                if not name:
                    break
                if pos + 18 > tree_end:
                    raise VpkPatchError("Truncated VPK directory entry")
                crc, preload_bytes, arch_idx, offset, length, _term = struct.unpack_from(
                    "<IHHIIH", vpk_bytes, pos
                )
                pos += 18
                if pos + preload_bytes > tree_end:
                    raise VpkPatchError("Truncated VPK preload bytes")
                preload = vpk_bytes[pos : pos + preload_bytes]
                pos += preload_bytes
                if arch_idx != VPK_INLINE_ARCHIVE:
                    raise VpkPatchError(
                        f"External VPK archive index {arch_idx} is not supported for patching"
                    )
                if offset + length > data_size:
                    raise VpkPatchError("VPK entry payload exceeds data section")
                payload = preload + vpk_bytes[data_start + offset : data_start + offset + length]
                if (zlib.crc32(payload) & 0xFFFFFFFF) != crc:
                    raise VpkPatchError(f"CRC mismatch inside VPK for {dir_part}/{name}.{ext}")

                clean_dir = "" if dir_part == " " else dir_part.strip("/")
                clean_name = name if ext == " " else f"{name}.{ext}"
                full_path = f"{clean_dir}/{clean_name}" if clean_dir else clean_name
                entries[full_path] = payload

    if pos != tree_end:
        raise VpkPatchError(f"VPK directory tree ended at {pos}, expected {tree_end}")
    return entries


def build_vpk(entries: dict[str, bytes]) -> bytes:
    """Build a self-contained Source 2 VPK v2 buffer with valid 48-byte MD5 footer."""
    grouped: dict[str, dict[str, list[tuple[str, bytes]]]] = defaultdict(lambda: defaultdict(list))
    for rel_path, payload in entries.items():
        ext, dir_part, stem = _split_vpk_path(rel_path)
        grouped[ext][dir_part].append((stem, payload))

    tree_buf = bytearray()
    data_buf = bytearray()

    for ext in sorted(grouped):
        tree_buf.extend(ext.encode("utf-8") + b"\x00")
        for dir_part in sorted(grouped[ext]):
            tree_buf.extend(dir_part.encode("utf-8") + b"\x00")
            for stem, payload in sorted(grouped[ext][dir_part], key=lambda item: item[0]):
                crc = zlib.crc32(payload) & 0xFFFFFFFF
                offset = len(data_buf)
                length = len(payload)
                data_buf.extend(payload)
                tree_buf.extend(stem.encode("utf-8") + b"\x00")
                tree_buf.extend(
                    struct.pack(
                        "<IHHIIH",
                        crc,
                        0,
                        VPK_INLINE_ARCHIVE,
                        offset,
                        length,
                        VPK_ENTRY_TERMINATOR,
                    )
                )
            tree_buf.append(0)
        tree_buf.append(0)
    tree_buf.append(0)

    tree_bytes = bytes(tree_buf)
    data_bytes = bytes(data_buf)
    header = struct.pack(
        "<7I",
        VPK_SIGNATURE,
        VPK_VERSION,
        len(tree_bytes),
        len(data_bytes),
        0,
        48,
        0,
    )
    tree_md5 = hashlib.md5(tree_bytes).digest()
    arch_md5 = hashlib.md5(b"").digest()
    whole_md5 = hashlib.md5(header + tree_bytes + data_bytes + tree_md5 + arch_md5).digest()
    return header + tree_bytes + data_bytes + tree_md5 + arch_md5 + whole_md5


def decompress_pieces(piece_paths: list[Path]) -> bytes:
    """Decompress one or more raw-deflate `.z` pieces into raw VPK bytes."""
    decoder = zlib.decompressobj(-zlib.MAX_WBITS)
    out = bytearray()
    for p in piece_paths:
        with p.open("rb") as f:
            while True:
                chunk = f.read(256 * 1024)
                if not chunk:
                    break
                out.extend(decoder.decompress(chunk))
    out.extend(decoder.flush())
    if not decoder.eof:
        raise VpkPatchError("Truncated raw-deflate stream")
    return bytes(out)


def deflate_and_split(
    vpk_bytes: bytes, *, max_piece_bytes: int = DEFAULT_MAX_PIECE_BYTES
) -> list[bytes]:
    """Raw-deflate `vpk_bytes` and split into chunks of at most `max_piece_bytes`."""
    if max_piece_bytes <= 0:
        raise VpkPatchError("max_piece_bytes must be > 0")
    comp = zlib.compressobj(level=6, method=zlib.DEFLATED, wbits=-zlib.MAX_WBITS)
    compressed = comp.compress(vpk_bytes) + comp.flush()
    if not compressed:
        raise VpkPatchError("Empty compressed output")
    return [
        compressed[i : i + max_piece_bytes]
        for i in range(0, len(compressed), max_piece_bytes)
    ]


def _active_remove_paths(remove_file: Path) -> list[str]:
    if not remove_file.is_file():
        return []
    out: list[str] = []
    for raw_line in remove_file.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if line and not line.startswith("#"):
            out.append(line.replace("\\", "/").lstrip("/"))
    return out


def _pak_patch_is_active(pak_dir: Path) -> bool:
    if not pak_dir.is_dir():
        return False
    overlay = pak_dir / "overlay"
    if overlay.is_dir() and any(p.is_file() for p in overlay.rglob("*")):
        return True
    if _active_remove_paths(pak_dir / "remove.txt"):
        return True
    if (pak_dir / "patch.py").is_file():
        return True
    return False


def has_active_patches(patches_dir: Path) -> bool:
    """Return True iff `patches_dir` defines at least one active in-place pak patch."""
    if not patches_dir.is_dir():
        return False
    return any(
        child.name != ENHANCED_HUD_DIR_NAME and _pak_patch_is_active(child)
        for child in patches_dir.iterdir()
        if child.is_dir()
    )


def has_enhanced_hud_patch(patches_dir: Path) -> bool:
    """Return True iff `patches/hud_enhanced/patch.py` exists."""
    return (patches_dir / ENHANCED_HUD_DIR_NAME / "patch.py").is_file()


def compute_patch_dir_sha256(patch_dir: Path) -> str:
    """Compute a deterministic SHA-256 over all source files in `patch_dir`."""
    h = hashlib.sha256()
    if not patch_dir.is_dir():
        return h.hexdigest().lower()
    files: list[tuple[str, Path]] = []
    for path in patch_dir.rglob("*"):
        if not path.is_file():
            continue
        rel = path.relative_to(patch_dir).as_posix()
        if "__pycache__" in path.parts or rel.endswith(".pyc"):
            continue
        files.append((rel, path))
    for rel, path in sorted(files, key=lambda item: item[0]):
        data = path.read_bytes()
        h.update(f"{rel}:{len(data)}\n".encode("utf-8"))
        h.update(data)
    return h.hexdigest().lower()


def _base_stem_from_url(first_url: str) -> str:
    filename = first_url.rsplit("/", 1)[-1]
    if not filename.endswith(".z"):
        raise VpkPatchError(f"Expected .z piece URL, got {first_url!r}")
    stem = filename[:-2]
    # Strip trailing .<idx> and .<sha_prefix>
    parts = stem.split(".")
    if len(parts) >= 3 and parts[-1].isdigit():
        return ".".join(parts[:-2])
    if len(parts) >= 2:
        return ".".join(parts[:-1])
    return stem


def _load_patch_module(patch_py: Path) -> Any:
    spec = importlib.util.spec_from_file_location("complock_pak_patch", str(patch_py))
    if spec is None or spec.loader is None:
        raise VpkPatchError(f"Cannot load patch module: {patch_py}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _load_transform(patch_py: Path) -> Any:
    return getattr(_load_patch_module(patch_py), "transform", None)


def apply_pak_patches(
    pack_data: dict[str, Any],
    parts_dir: Path,
    patches_dir: Path,
    *,
    max_piece_bytes: int = DEFAULT_MAX_PIECE_BYTES,
) -> tuple[dict[str, Any], bool]:
    """Apply active `patches/<pak_name>/` modifications and rebuild affected `.z` parts."""
    if not has_active_patches(patches_dir):
        return pack_data, False

    patched = copy.deepcopy(pack_data)
    any_modified = False

    for pak_name, pak_obj in patched["files"].items():
        if pak_name == ENHANCED_HUD_DIR_NAME:
            continue
        pak_dir = patches_dir / pak_name
        if not _pak_patch_is_active(pak_dir):
            continue

        parts = pak_obj.get("parts") or []
        if len(parts) != 1:
            raise VpkPatchError(
                f"Pak {pak_name!r} has {len(parts)} parts; patching supports single-part paks"
            )
        part = parts[0]
        raw_urls = part["url"]
        urls = [raw_urls] if isinstance(raw_urls, str) else list(raw_urls)
        piece_paths = [parts_dir / u.rsplit("/", 1)[-1] for u in urls]
        vpk_bytes = decompress_pieces(piece_paths)
        entries = read_vpk(vpk_bytes)

        for rel in _active_remove_paths(pak_dir / "remove.txt"):
            entries.pop(rel, None)

        overlay_dir = pak_dir / "overlay"
        if overlay_dir.is_dir():
            for src_file in sorted(overlay_dir.rglob("*")):
                if src_file.is_file():
                    rel = src_file.relative_to(overlay_dir).as_posix()
                    entries[rel] = src_file.read_bytes()

        patch_py = pak_dir / "patch.py"
        if patch_py.is_file():
            fn = _load_transform(patch_py)
            if callable(fn):
                result = fn(entries)
                if isinstance(result, dict):
                    entries = result

        rebuilt_vpk = build_vpk(entries)
        new_size = len(rebuilt_vpk)
        new_crc = zlib.crc32(rebuilt_vpk) & 0xFFFFFFFF
        new_sha256 = hashlib.sha256(rebuilt_vpk).hexdigest().lower()
        new_prefix = new_sha256[:10]
        chunks = deflate_and_split(rebuilt_vpk, max_piece_bytes=max_piece_bytes)
        new_csize = sum(len(c) for c in chunks)

        stem = _base_stem_from_url(urls[0])
        for old_path in piece_paths:
            old_path.unlink(missing_ok=True)

        if len(chunks) == 1:
            new_name = f"{stem}.{new_prefix}.z"
            (parts_dir / new_name).write_bytes(chunks[0])
            part["url"] = f"/dl/pack/{new_name}"
        else:
            new_urls: list[str] = []
            for idx, chunk in enumerate(chunks):
                new_name = f"{stem}.{new_prefix}.{idx}.z"
                (parts_dir / new_name).write_bytes(chunk)
                new_urls.append(f"/dl/pack/{new_name}")
            part["url"] = new_urls

        part["size"] = new_size
        part["csize"] = new_csize
        part["crc"] = new_crc
        part["sha256"] = new_sha256
        any_modified = True

    return patched, any_modified


def _build_one_enhanced_pak(
    pak_name: str,
    pak_obj: dict[str, Any],
    parts_dir: Path,
    transform_fn: Any,
    *,
    max_piece_bytes: int,
) -> dict[str, Any]:
    parts = pak_obj.get("parts") or []
    if len(parts) != 1:
        raise VpkPatchError(
            f"HUD pak {pak_name!r} has {len(parts)} parts; enhanced builder expects 1 part"
        )
    upstream_part = parts[0]
    raw_urls = upstream_part["url"]
    urls = [raw_urls] if isinstance(raw_urls, str) else list(raw_urls)
    piece_paths = [parts_dir / u.rsplit("/", 1)[-1] for u in urls]
    vpk_bytes = decompress_pieces(piece_paths)
    entries = read_vpk(vpk_bytes)

    result = transform_fn(entries)
    if isinstance(result, dict):
        entries = result

    rebuilt_vpk = build_vpk(entries)
    new_size = len(rebuilt_vpk)
    new_crc = zlib.crc32(rebuilt_vpk) & 0xFFFFFFFF
    uncompressed_sha = hashlib.sha256(rebuilt_vpk).hexdigest().lower()
    new_prefix = uncompressed_sha[:10]
    chunks = deflate_and_split(rebuilt_vpk, max_piece_bytes=max_piece_bytes)
    new_csize = sum(len(c) for c in chunks)

    stem = f"{_base_stem_from_url(urls[0])}_enhanced"
    pieces: list[dict[str, Any]] = []
    if len(chunks) == 1:
        fname = f"{stem}.{new_prefix}.z"
        (parts_dir / fname).write_bytes(chunks[0])
        url_field: str | list[str] = f"/dl/pack/{fname}"
        pieces.append(
            {
                "source_url": f"/dl/pack/{fname}",
                "filename": fname,
                "size": len(chunks[0]),
                "sha256": hashlib.sha256(chunks[0]).hexdigest().lower(),
            }
        )
    else:
        url_list: list[str] = []
        for idx, chunk in enumerate(chunks):
            fname = f"{stem}.{new_prefix}.{idx}.z"
            (parts_dir / fname).write_bytes(chunk)
            rel_url = f"/dl/pack/{fname}"
            url_list.append(rel_url)
            pieces.append(
                {
                    "source_url": rel_url,
                    "filename": fname,
                    "size": len(chunk),
                    "sha256": hashlib.sha256(chunk).hexdigest().lower(),
                }
            )
        url_field = url_list

    orig_title = str(pak_obj.get("title") or "HUD++")
    return {
        "title": f"{orig_title} (Enhanced)",
        "upstream_pak": pak_name,
        "upstream_crc": upstream_part["crc"],
        "parts": [
            {
                "name": upstream_part["name"],
                "size": new_size,
                "crc": new_crc,
                "csize": new_csize,
                "url": url_field,
                "uncompressed_sha256": uncompressed_sha,
                "pieces": pieces,
            }
        ],
    }


def build_enhanced_hud_paks(
    pack_data: dict[str, Any],
    parts_dir: Path,
    patches_dir: Path,
    *,
    max_piece_bytes: int = DEFAULT_MAX_PIECE_BYTES,
) -> dict[str, Any]:
    """Build side-by-side Enhanced HUD++ `.z` paks without mutating upstream paks."""
    enhanced_dir = patches_dir / ENHANCED_HUD_DIR_NAME
    patch_py = enhanced_dir / "patch.py"
    if not patch_py.is_file():
        raise VpkPatchError(f"Missing enhanced HUD patch module: {patch_py}")

    module = _load_patch_module(patch_py)
    transform_fn = getattr(module, "transform", None)
    if not callable(transform_fn):
        raise VpkPatchError(f"{patch_py} must define callable transform(entries)")
    raw_enhancements = getattr(module, "ENHANCEMENTS", [])
    enhancements = [
        {
            "id": str(item["id"]),
            "title": str(item["title"]),
            "desc": str(item["desc"]),
        }
        for item in raw_enhancements
    ]

    hud_base = next(
        (b for b in pack_data.get("base", []) if isinstance(b, dict) and b.get("id") == "hud"),
        None,
    )
    if hud_base is None:
        raise VpkPatchError("pack-data.json has no base entry with id='hud'")

    files = pack_data.get("files") or {}
    default_pak_name = hud_base.get("pak")
    if not isinstance(default_pak_name, str) or default_pak_name not in files:
        raise VpkPatchError(f"HUD base pak {default_pak_name!r} missing from files")

    default_entry = _build_one_enhanced_pak(
        default_pak_name,
        files[default_pak_name],
        parts_dir,
        transform_fn,
        max_piece_bytes=max_piece_bytes,
    )

    variants_out: dict[str, dict[str, Any]] = {}
    for flag, pak_name in sorted((hud_base.get("variants") or {}).items()):
        if not isinstance(pak_name, str) or pak_name not in files:
            raise VpkPatchError(f"HUD variant {flag!r} -> {pak_name!r} missing from files")
        variants_out[str(flag)] = _build_one_enhanced_pak(
            pak_name,
            files[pak_name],
            parts_dir,
            transform_fn,
            max_piece_bytes=max_piece_bytes,
        )

    return {
        "patches_sha256": compute_patch_dir_sha256(enhanced_dir),
        "enhancements": enhancements,
        "hud": {
            "default": default_entry,
            "variants": variants_out,
        },
    }
