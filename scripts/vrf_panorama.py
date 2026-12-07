#!/usr/bin/env python3
"""Minimal fail-closed reader/rewriter for Source 2 compiled Panorama VRF assets."""

from __future__ import annotations

import struct
import zlib

VRF_HEADER_VERSION = 12


class VrfError(ValueError):
    """Raised when a compiled Source 2 Panorama resource has an unexpected layout."""


def _parse_data_block(vrf_bytes: bytes) -> tuple[int, int, int]:
    """Return `(entry_pos, abs_off, bsize)` for the final `DATA` block of a VRF buffer."""
    if len(vrf_bytes) < 16:
        raise VrfError("VRF buffer shorter than 16-byte header")
    file_size, hdr_ver, _res_ver, block_offset_rel, block_count = struct.unpack_from(
        "<IHHII", vrf_bytes, 0
    )
    if hdr_ver != VRF_HEADER_VERSION:
        raise VrfError(f"Unsupported VRF header version: {hdr_ver}")
    if file_size != len(vrf_bytes):
        raise VrfError(f"VRF file_size {file_size} != buffer length {len(vrf_bytes)}")

    block_list_pos = 8 + block_offset_rel
    if block_list_pos < 16 or block_list_pos + block_count * 12 > len(vrf_bytes):
        raise VrfError("VRF block table exceeds buffer length")

    data_entry: tuple[int, int, int] | None = None
    max_block_end = 0
    for i in range(block_count):
        entry_pos = block_list_pos + i * 12
        btype = vrf_bytes[entry_pos : entry_pos + 4]
        rel_off, bsize = struct.unpack_from("<II", vrf_bytes, entry_pos + 4)
        abs_off = entry_pos + 4 + rel_off
        block_end = abs_off + bsize
        if abs_off < block_list_pos + block_count * 12 or block_end > len(vrf_bytes):
            raise VrfError(f"VRF block {btype!r} out of bounds")
        if block_end > max_block_end:
            max_block_end = block_end
        if btype == b"DATA":
            if data_entry is not None:
                raise VrfError("Multiple DATA blocks in VRF resource")
            data_entry = (entry_pos, abs_off, bsize)

    if data_entry is None:
        raise VrfError("VRF resource contains no DATA block")
    _entry_pos, abs_off, bsize = data_entry
    if abs_off + bsize != len(vrf_bytes) or max_block_end != abs_off + bsize:
        raise VrfError("DATA block is not the final block in VRF resource")
    return data_entry


def _replace_data_block(vrf_bytes: bytes, new_payload: bytes) -> bytes:
    entry_pos, abs_off, _old_size = _parse_data_block(vrf_bytes)
    out = bytearray(vrf_bytes[:abs_off])
    out.extend(new_payload)
    struct.pack_into("<I", out, entry_pos + 8, len(new_payload))
    struct.pack_into("<I", out, 0, len(out))
    return bytes(out)


def read_vjs(vrf_bytes: bytes) -> str:
    """Extract UTF-8 JavaScript source from a compiled `.vjs_c` VRF resource."""
    _entry_pos, abs_off, bsize = _parse_data_block(vrf_bytes)
    try:
        return vrf_bytes[abs_off : abs_off + bsize].decode("utf-8")
    except UnicodeDecodeError as err:
        raise VrfError(f"Invalid UTF-8 in .vjs_c DATA block: {err}") from err


def write_vjs(vrf_bytes: bytes, js_text: str) -> bytes:
    """Rewrite a compiled `.vjs_c` VRF resource with updated UTF-8 JavaScript source."""
    _parse_data_block(vrf_bytes)
    return _replace_data_block(vrf_bytes, js_text.encode("utf-8"))


def read_vcss(vrf_bytes: bytes) -> str:
    """Extract and CRC-verify UTF-8 CSS text from a compiled `.vcss_c` VRF resource."""
    _entry_pos, abs_off, bsize = _parse_data_block(vrf_bytes)
    if bsize < 6:
        raise VrfError(f".vcss_c DATA block too short: {bsize} bytes")
    data = vrf_bytes[abs_off : abs_off + bsize]
    stored_crc, image_ref_count = struct.unpack_from("<IH", data, 0)
    if image_ref_count != 0:
        raise VrfError(
            f"Refused .vcss_c with {image_ref_count} compiled image refs (expected 0)"
        )
    body = data[6:]
    actual_crc = zlib.crc32(body) & 0xFFFFFFFF
    if actual_crc != stored_crc:
        raise VrfError(
            f".vcss_c DATA CRC mismatch: stored={stored_crc:#010x}, actual={actual_crc:#010x}"
        )
    try:
        return body.decode("utf-8")
    except UnicodeDecodeError as err:
        raise VrfError(f"Invalid UTF-8 in .vcss_c DATA block: {err}") from err


def write_vcss(vrf_bytes: bytes, css_text: str) -> bytes:
    """Rewrite a compiled `.vcss_c` VRF resource (with `image_ref_count == 0`)."""
    # Validate existing header/CRC and image_ref_count == 0 before replacing.
    read_vcss(vrf_bytes)
    body = css_text.encode("utf-8")
    crc = zlib.crc32(body) & 0xFFFFFFFF
    payload = struct.pack("<IH", crc, 0) + body
    return _replace_data_block(vrf_bytes, payload)
