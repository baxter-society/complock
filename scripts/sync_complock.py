#!/usr/bin/env python3
"""Sync and verify an archival mirror of deadlockconfig.com CompLock data.

Stores deterministic JSON, gameinfo.gi, manifests, checksums, and the static
site mirror (including docs, builders, fonts, and preview media) in git, while
verifying compressed `.z` mod pak parts against raw-deflate VPK magic, byte
size, CRC32, and SHA-256 prefix for immutable GitHub Release publishing.
"""

from __future__ import annotations

import argparse
import base64
import copy
import datetime as dt
import hashlib
import html
import json
import os
import re
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from pathlib import Path
from typing import Any, Callable

import vpk_patch

SITE_ORIGIN = "https://deadlockconfig.com"
USER_AGENT = "baxter-society-shiv-mirror/1.0"
SCHEMA_VERSION = 1

PACK_FEED_PATH = "/docs/pack/pack-data.json"
PACK_SIG_PATH = "/docs/pack/pack-data.json.sig"
PINNED_PUBLIC_KEY_B64 = "H39tHmpMMh5GnB4Kg0EgEs2BAKlSdC2yOrdskMBzTsU="
MAX_PACK_BYTES = 16 * 1024 * 1024
MAX_SIG_BYTES = 4096
DEFAULT_SIG_RETRY_DELAY_SECS = 305

MAX_HTML_BYTES = 16 * 1024 * 1024
MAX_ASSET_BYTES = 32 * 1024 * 1024
MAX_PART_BYTES = 150 * 1024 * 1024
HTTP_TIMEOUT_SECS = 60
HTTP_RETRIES = 3
VPK_MAGIC = b"\x34\x12\xaa\x55"

SEED_PAGES = [
    "/",
    "/docs/about/",
    "/docs/benchmarks/",
    "/docs/changelog/",
    "/docs/cvars/",
    "/docs/guide/",
    "/docs/hitsound/",
    "/docs/hpbars/",
    "/docs/privacy/",
]

_CF_EMAIL_ANCHOR_RE = re.compile(
    r'<a\b[^>]*\bhref=["\']/cdn-cgi/l/email-protection#([0-9a-fA-F]+)["\'][^>]*>.*?</a>',
    re.DOTALL | re.IGNORECASE,
)
_CF_EMAIL_SPAN_RE = re.compile(
    r'<span\b[^>]*\bdata-cfemail=["\']([0-9a-fA-F]+)["\'][^>]*>.*?</span>',
    re.DOTALL | re.IGNORECASE,
)
_CF_EMAIL_SCRIPT_RE = re.compile(
    r'<script\b[^>]*\bsrc=["\']/cdn-cgi/scripts/[^"\']*["\'][^>]*>\s*</script>',
    re.DOTALL | re.IGNORECASE,
)
_CF_BEACON_SCRIPT_RE = re.compile(
    r'<script\b[^>]*\bsrc=["\']https?://static\.cloudflareinsights\.com/[^"\']*["\'][^>]*>\s*</script>\s*',
    re.DOTALL | re.IGNORECASE,
)
_HTML_ATTR_RE = re.compile(
    r"""(?:href|src|poster|data-src)\s*=\s*["']([^"'#]+)(?:#[^"']*)?["']""",
    re.IGNORECASE,
)
_CSS_URL_RE = re.compile(r"""url\(\s*["']?([^)"'\s]+)["']?\s*\)""", re.IGNORECASE)
_JS_ROOT_ASSET_RE = re.compile(
    r"""["'](/(?:docs|dl|fonts|img|js|css|assets|pack)/[^"'\s*<>)]+)["']"""
)
_HP_SCENE_RE = re.compile(r"\bvar\s+HpScene\s*=\s*(\{.*\})\s*;?", re.DOTALL)
_HEX_RE = re.compile(r"^[0-9a-fA-F]+$")
_MEDIA_KEYS = frozenset({"before", "after", "src", "webm", "mp4", "poster"})
_STATIC_EXTS = frozenset(
    {
        ".webp",
        ".png",
        ".jpg",
        ".jpeg",
        ".gif",
        ".svg",
        ".ico",
        ".mp4",
        ".webm",
        ".woff2",
        ".woff",
        ".css",
        ".js",
        ".mjs",
        ".json",
        ".vpk",
        ".bin",
        ".txt",
        ".xml",
    }
)


class SyncError(Exception):
    """Raised on any validation, fetch, or verification failure."""


class SignatureVerificationError(SyncError):
    """Raised when the detached Ed25519 signature over pack-data.json fails verification."""


# RFC 8032 Ed25519 constants for zero-dependency signature verification.
_ED25519_P = (1 << 255) - 19
_ED25519_L = (1 << 252) + 27742317777372353535851937790883648493
_ED25519_D = (-121665 * pow(121666, -1, _ED25519_P)) % _ED25519_P
_ED25519_2D = (2 * _ED25519_D) % _ED25519_P
_ED25519_I = pow(2, (_ED25519_P - 1) // 4, _ED25519_P)
_ED25519_BY = (4 * pow(5, -1, _ED25519_P)) % _ED25519_P
_ED25519_BX = 15112221349535400772501151409588531511454012693041857206046113283949847762202
_ED25519_B = (_ED25519_BX, _ED25519_BY, 1, (_ED25519_BX * _ED25519_BY) % _ED25519_P)
_ED25519_ID = (0, 1, 1, 0)


def _ed_add(
    p1: tuple[int, int, int, int], p2: tuple[int, int, int, int]
) -> tuple[int, int, int, int]:
    x1, y1, z1, t1 = p1
    x2, y2, z2, t2 = p2
    a = ((y1 - x1) * (y2 - x2)) % _ED25519_P
    b = ((y1 + x1) * (y2 + x2)) % _ED25519_P
    c = (t1 * _ED25519_2D * t2) % _ED25519_P
    d = (2 * z1 * z2) % _ED25519_P
    e = b - a
    f = d - c
    g = d + c
    h = b + a
    return (
        (e * f) % _ED25519_P,
        (g * h) % _ED25519_P,
        (f * g) % _ED25519_P,
        (e * h) % _ED25519_P,
    )


def _ed_mul(pt: tuple[int, int, int, int], scalar: int) -> tuple[int, int, int, int]:
    res = _ED25519_ID
    acc = pt
    while scalar > 0:
        if scalar & 1:
            res = _ed_add(res, acc)
        acc = _ed_add(acc, acc)
        scalar >>= 1
    return res


def _ed_decode_point(raw: bytes) -> tuple[int, int, int, int] | None:
    if len(raw) != 32:
        return None
    y = int.from_bytes(raw, "little")
    sign = y >> 255
    y &= (1 << 255) - 1
    if y >= _ED25519_P:
        return None
    y2 = (y * y) % _ED25519_P
    u = (y2 - 1) % _ED25519_P
    v = (_ED25519_D * y2 + 1) % _ED25519_P
    v3 = pow(v, 3, _ED25519_P)
    v7 = (v3 * v3 * v) % _ED25519_P
    x = (u * v3 * pow((u * v7) % _ED25519_P, (_ED25519_P - 5) // 8, _ED25519_P)) % _ED25519_P
    vx2 = (v * x * x) % _ED25519_P
    if vx2 != u:
        if vx2 == (-u) % _ED25519_P:
            x = (x * _ED25519_I) % _ED25519_P
        else:
            return None
    if x == 0 and sign == 1:
        return None
    if (x & 1) != sign:
        x = _ED25519_P - x
    return (x, y, 1, (x * y) % _ED25519_P)


def verify_ed25519_signature(pubkey: bytes, message: bytes, sig: bytes) -> bool:
    """Verify an RFC 8032 Ed25519 signature over `message`."""
    if len(pubkey) != 32 or len(sig) != 64:
        return False
    r_bytes = sig[:32]
    s = int.from_bytes(sig[32:], "little")
    if s >= _ED25519_L:
        return False
    a_pt = _ed_decode_point(pubkey)
    r_pt = _ed_decode_point(r_bytes)
    if a_pt is None or r_pt is None:
        return False
    k = int.from_bytes(hashlib.sha512(r_bytes + pubkey + message).digest(), "little") % _ED25519_L
    lhs = _ed_mul(_ED25519_B, s)
    rhs = _ed_add(r_pt, _ed_mul(a_pt, k))
    return (
        (lhs[0] * rhs[2] - rhs[0] * lhs[2]) % _ED25519_P == 0
        and (lhs[1] * rhs[2] - rhs[1] * lhs[2]) % _ED25519_P == 0
    )


def decode_base64_exact(
    raw: bytes,
    *,
    expected_len: int,
    label: str,
    exc_cls: type[SyncError] = SyncError,
) -> bytes:
    """Strictly decode Base64 bytes (ignoring outer whitespace) and enforce exact length."""
    try:
        decoded = base64.b64decode(raw.strip(), validate=True)
    except Exception as err:
        raise exc_cls(f"Invalid Base64 in {label}: {err}") from err
    if len(decoded) != expected_len:
        raise exc_cls(f"Invalid {label} length: got {len(decoded)} bytes, expected {expected_len}")
    return decoded


def verify_pack_signature(
    pack_bytes: bytes,
    sig_bytes: bytes,
    *,
    public_key_b64: str = PINNED_PUBLIC_KEY_B64,
) -> None:
    """Verify Base64 Ed25519 detached signature against exact raw `pack-data.json` bytes."""
    pubkey = decode_base64_exact(
        public_key_b64.encode("ascii"),
        expected_len=32,
        label="pinned public key",
        exc_cls=SyncError,
    )
    sig = decode_base64_exact(
        sig_bytes,
        expected_len=64,
        label="pack-data.json.sig",
        exc_cls=SignatureVerificationError,
    )
    if not verify_ed25519_signature(pubkey, pack_bytes, sig):
        raise SignatureVerificationError(
            "Ed25519 signature verification failed for pack-data.json"
        )


class _SameOriginRedirectHandler(urllib.request.HTTPRedirectHandler):
    def __init__(self, allowed_origin: str) -> None:
        super().__init__()
        self.allowed_origin = allowed_origin

    def redirect_request(self, req: urllib.request.Request, fp: Any, code: int, msg: str, headers: Any, newurl: str) -> urllib.request.Request | None:
        target = urllib.parse.urljoin(req.full_url, newurl)
        parsed = urllib.parse.urlsplit(target)
        origin = f"{parsed.scheme}://{parsed.netloc}".lower()
        if parsed.scheme != "https" or origin != self.allowed_origin.lower():
            raise SyncError(f"Refused redirect outside {self.allowed_origin}: {target!r}")
        if parsed.username is not None or parsed.password is not None:
            raise SyncError(f"Refused redirect with userinfo: {target!r}")
        return super().redirect_request(req, fp, code, msg, headers, target)


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest().lower()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(256 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest().lower()


def write_atomic(dest: Path, data: bytes) -> bool:
    """Write `data` to `dest` atomically; return True iff file content changed."""
    if dest.is_file() and dest.read_bytes() == data:
        return False
    dest.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{dest.name}.", dir=str(dest.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.chmod(tmp_path, 0o644)
        os.replace(tmp_path, dest)
    except BaseException:
        tmp_path.unlink(missing_ok=True)
        raise
    return True


def write_text_atomic(dest: Path, text: str) -> bool:
    return write_atomic(dest, text.encode("utf-8"))


def decode_cfemail(hex_str: str) -> str:
    if len(hex_str) < 4 or len(hex_str) % 2 != 0 or not _HEX_RE.match(hex_str):
        raise SyncError(f"Invalid Cloudflare cfemail payload: {hex_str!r}")
    key = int(hex_str[:2], 16)
    raw = bytes(int(hex_str[i : i + 2], 16) ^ key for i in range(2, len(hex_str), 2))
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError as err:
        raise SyncError(f"Non-UTF-8 Cloudflare cfemail payload: {err}") from err


def normalize_html(html_text: str) -> str:
    """Normalize randomized Cloudflare email-protection markup deterministically."""

    def replace_anchor(match: re.Match[str]) -> str:
        email = html.escape(decode_cfemail(match.group(1)), quote=True)
        return f'<a href="mailto:{email}">{email}</a>'

    def replace_span(match: re.Match[str]) -> str:
        return html.escape(decode_cfemail(match.group(1)), quote=False)

    out = _CF_EMAIL_ANCHOR_RE.sub(replace_anchor, html_text)
    out = _CF_EMAIL_SPAN_RE.sub(replace_span, out)
    out = _CF_EMAIL_SCRIPT_RE.sub("", out)
    out = _CF_BEACON_SCRIPT_RE.sub("", out)
    return out


def url_sha_prefix(url: str) -> str | None:
    """Match shiv-core's `url_sha_prefix` for `<name>.<hex>.z` and `<name>.<hex>.<idx>.z`."""
    if not url.endswith(".z"):
        return None
    stem = url[:-2]
    if "." not in stem:
        return None
    body, tail = stem.rsplit(".", 1)
    if _is_sha_prefix(tail):
        return tail
    if not tail or not tail.isdigit():
        return None
    if "." not in body:
        return None
    _, hex_part = body.rsplit(".", 1)
    return hex_part if _is_sha_prefix(hex_part) else None


def _is_sha_prefix(token: str) -> bool:
    return len(token) >= 6 and all(c in "0123456789abcdef" for c in token)


def validate_site_rel_url(raw_url: str, *, allow_query: bool = True) -> tuple[str, str]:
    """Validate an origin-relative URL path and return `(fetch_path, clean_path)`."""
    if not isinstance(raw_url, str) or not raw_url:
        raise SyncError(f"Empty or non-string URL: {raw_url!r}")
    if any(ord(ch) < 32 or ch.isspace() for ch in raw_url):
        raise SyncError(f"Refused URL with control/whitespace characters: {raw_url!r}")
    if "\\" in raw_url:
        raise SyncError(f"Refused URL with backslash: {raw_url!r}")
    if not raw_url.startswith("/") or raw_url.startswith("//"):
        raise SyncError(f"Refused non-relative URL: {raw_url!r}")
    parsed = urllib.parse.urlsplit(raw_url)
    if parsed.scheme or parsed.netloc:
        raise SyncError(f"Refused URL with scheme or netloc: {raw_url!r}")
    clean_path = parsed.path
    if not clean_path.startswith("/"):
        raise SyncError(f"Refused relative path without leading slash: {raw_url!r}")
    segments = [seg for seg in clean_path.split("/") if seg]
    if any(seg in (".", "..") for seg in segments):
        raise SyncError(f"Refused path traversal segment in URL: {raw_url!r}")
    if not allow_query and parsed.query:
        raise SyncError(f"Unexpected query string in part URL: {raw_url!r}")
    fetch_path = clean_path + (f"?{parsed.query}" if parsed.query else "")
    return fetch_path, clean_path


def site_path_to_relpath(clean_path: str) -> Path:
    """Map a clean URL path (no query string) to a relative path under `site/`."""
    _, validated = validate_site_rel_url(clean_path, allow_query=False)
    if validated == "/":
        return Path("index.html")
    trimmed = validated.lstrip("/")
    if validated.endswith("/"):
        return Path(trimmed) / "index.html"
    return Path(trimmed)


def resolve_part_url(raw_url: str) -> str:
    """Resolve a part URL against `SITE_ORIGIN/` while enforcing same-origin HTTPS and clean path."""
    if not isinstance(raw_url, str) or not raw_url:
        raise SyncError(f"Empty or non-string part URL: {raw_url!r}")
    if any(ord(ch) < 32 or ch.isspace() for ch in raw_url):
        raise SyncError(f"Refused part URL with control/whitespace characters: {raw_url!r}")
    if "\\" in raw_url:
        raise SyncError(f"Refused part URL with backslash: {raw_url!r}")
    raw_parsed = urllib.parse.urlsplit(raw_url)
    if raw_parsed.username is not None or raw_parsed.password is not None:
        raise SyncError(f"Refused part URL with userinfo: {raw_url!r}")
    if raw_parsed.query or raw_parsed.fragment:
        raise SyncError(f"Unexpected query/fragment in part URL: {raw_url!r}")
    raw_segments = [seg for seg in raw_parsed.path.split("/") if seg]
    if any(seg in (".", "..") for seg in raw_segments):
        raise SyncError(f"Refused path traversal segment in part URL: {raw_url!r}")

    resolved = urllib.parse.urljoin(f"{SITE_ORIGIN}/", raw_url)
    parsed = urllib.parse.urlsplit(resolved)
    origin = f"{parsed.scheme}://{parsed.netloc}".lower()
    if parsed.scheme != "https" or origin != SITE_ORIGIN:
        raise SyncError(f"Refused part URL outside {SITE_ORIGIN}: {raw_url!r}")
    if parsed.username is not None or parsed.password is not None:
        raise SyncError(f"Refused part URL with userinfo: {raw_url!r}")
    if parsed.query or parsed.fragment:
        raise SyncError(f"Unexpected query/fragment in part URL: {raw_url!r}")
    clean_path = parsed.path
    if not clean_path.startswith("/"):
        raise SyncError(f"Refused resolved part path without leading slash: {raw_url!r}")
    segments = [seg for seg in clean_path.split("/") if seg]
    if any(seg in (".", "..") for seg in segments):
        raise SyncError(f"Refused path traversal segment in part URL: {raw_url!r}")
    return clean_path


def fetch_verified_pack_feed(
    fetch_fn: Callable[[str, int], bytes],
    *,
    public_key_b64: str = PINNED_PUBLIC_KEY_B64,
    sig_retry_delay: float = DEFAULT_SIG_RETRY_DELAY_SECS,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> tuple[bytes, bytes, dict[str, Any]]:
    """Fetch `pack-data.json` + `.sig`, verify Ed25519 before parsing, retrying once on cache skew."""
    last_err: SignatureVerificationError | None = None
    for attempt in range(2):
        raw_pack_bytes = fetch_fn(PACK_FEED_PATH, MAX_PACK_BYTES)
        raw_sig_bytes = fetch_fn(PACK_SIG_PATH, MAX_SIG_BYTES)
        try:
            verify_pack_signature(raw_pack_bytes, raw_sig_bytes, public_key_b64=public_key_b64)
            break
        except SignatureVerificationError as err:
            last_err = err
            if attempt == 0:
                print(
                    f"warning: {err}; waiting {sig_retry_delay:g}s and re-fetching feed and signature",
                    file=sys.stderr,
                )
                if sig_retry_delay > 0:
                    sleep_fn(sig_retry_delay)
            else:
                raise
    else:
        raise last_err or SignatureVerificationError("Failed to verify pack-data.json")

    try:
        parsed = json.loads(raw_pack_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as err:
        raise SyncError(f"Invalid verified pack-data JSON: {err}") from err
    validate_pack_data(parsed)
    return raw_pack_bytes, raw_sig_bytes, parsed


def validate_pack_data(data: Any) -> None:
    if not isinstance(data, dict):
        raise SyncError("pack-data must be a JSON object")
    game = data.get("game")
    if not isinstance(game, str) or not game.isdigit():
        raise SyncError(f"pack-data.game must be digit string, got {game!r}")
    revision = data.get("revision")
    if not isinstance(revision, int) or isinstance(revision, bool) or revision <= 0:
        raise SyncError(f"pack-data.revision must be a positive integer, got {revision!r}")
    gameinfo = data.get("gameinfo")
    if not isinstance(gameinfo, str) or not gameinfo.strip():
        raise SyncError("pack-data.gameinfo must be a non-empty string")
    files = data.get("files")
    if not isinstance(files, dict) or not files:
        raise SyncError("pack-data.files must be a non-empty object")
    if not isinstance(data.get("option"), list):
        raise SyncError("pack-data.option must be a list")
    if not isinstance(data.get("base"), list):
        raise SyncError("pack-data.base must be a list")


def collect_pack_parts(data: dict[str, Any]) -> list[dict[str, Any]]:
    """Collect and validate all pak parts and their piece URLs from `pack-data`."""
    collected: list[dict[str, Any]] = []
    seen_filename_to_url: dict[str, str] = {}
    files = data["files"]
    for pak_name, pak_obj in files.items():
        if not isinstance(pak_obj, dict):
            raise SyncError(f"files[{pak_name!r}] must be an object")
        parts = pak_obj.get("parts")
        if not isinstance(parts, list) or not parts:
            raise SyncError(f"files[{pak_name!r}].parts must be a non-empty list")
        for idx, part in enumerate(parts):
            if not isinstance(part, dict):
                raise SyncError(f"files[{pak_name!r}].parts[{idx}] must be an object")
            part_name = part.get("name")
            size = part.get("size")
            csize = part.get("csize")
            crc = part.get("crc")
            part_sha256 = part.get("sha256")
            raw_urls = part.get("url")
            if not isinstance(part_name, str) or not part_name:
                raise SyncError(f"Missing part name in {pak_name}[{idx}]")
            if not isinstance(size, int) or isinstance(size, bool) or size <= 0:
                raise SyncError(f"Invalid size for {pak_name}/{part_name}: {size!r}")
            if not isinstance(csize, int) or isinstance(csize, bool) or csize <= 0:
                raise SyncError(f"Invalid csize for {pak_name}/{part_name}: {csize!r}")
            if not isinstance(crc, int) or isinstance(crc, bool) or crc < 0 or crc > 0xFFFFFFFF:
                raise SyncError(f"Invalid crc for {pak_name}/{part_name}: {crc!r}")
            if not isinstance(part_sha256, str) or len(part_sha256) != 64 or not _HEX_RE.match(part_sha256):
                raise SyncError(f"Invalid sha256 for {pak_name}/{part_name}: {part_sha256!r}")
            part_sha256 = part_sha256.lower()
            if isinstance(raw_urls, str):
                urls = [raw_urls]
                is_list = False
            elif isinstance(raw_urls, list) and raw_urls and all(isinstance(u, str) for u in raw_urls):
                urls = list(raw_urls)
                is_list = True
            else:
                raise SyncError(f"Invalid url field in {pak_name}/{part_name}: {raw_urls!r}")

            pieces: list[dict[str, str]] = []
            for url in urls:
                clean_url = resolve_part_url(url)
                filename = clean_url.rsplit("/", 1)[-1]
                if not filename or filename in (".", "..") or "/" in filename or "\\" in filename:
                    raise SyncError(f"Unsafe part filename in {clean_url!r}")
                prev = seen_filename_to_url.get(filename)
                if prev is not None and prev != clean_url:
                    raise SyncError(
                        f"Duplicate filename {filename!r} for distinct URLs {prev!r} and {clean_url!r}"
                    )
                seen_filename_to_url[filename] = clean_url
                pieces.append({"source_url": clean_url, "filename": filename})

            collected.append(
                {
                    "pak": pak_name,
                    "name": part_name,
                    "size": size,
                    "csize": csize,
                    "crc": crc,
                    "sha256": part_sha256,
                    "urls_is_list": is_list,
                    "pieces": pieces,
                }
            )
    return collected


def verify_part_pieces(
    piece_paths: list[Path],
    *,
    expected_size: int,
    expected_csize: int,
    expected_crc: int,
    expected_sha256: str | None = None,
    first_url: str,
) -> tuple[str, list[dict[str, Any]]]:
    """Verify compressed piece sizes, raw deflate VPK payload, CRC32, SHA-256, and prefix."""
    if not piece_paths:
        raise SyncError("No piece files provided")

    total_compressed = 0
    piece_records: list[dict[str, Any]] = []
    for p in piece_paths:
        if not p.is_file():
            raise SyncError(f"Missing part piece file: {p}")
        st_size = p.stat().st_size
        total_compressed += st_size
        piece_records.append(
            {
                "filename": p.name,
                "size": st_size,
                "sha256": sha256_file(p),
            }
        )

    if total_compressed != expected_csize:
        raise SyncError(
            f"Compressed size mismatch for {first_url}: got {total_compressed}, expected {expected_csize}"
        )

    decoder = zlib.decompressobj(-zlib.MAX_WBITS)
    crc = 0
    uncompressed_sha = hashlib.sha256()
    written = 0
    head = bytearray()

    try:
        for p in piece_paths:
            with p.open("rb") as f:
                while True:
                    chunk = f.read(256 * 1024)
                    if not chunk:
                        break
                    out = decoder.decompress(chunk)
                    if out:
                        written += len(out)
                        if written > expected_size:
                            raise SyncError(
                                f"Decompressed stream for {first_url} exceeds declared size {expected_size}"
                            )
                        if len(head) < 4:
                            need = 4 - len(head)
                            head.extend(out[:need])
                            if len(head) == 4 and bytes(head) != VPK_MAGIC:
                                raise SyncError(
                                    f"Decompressed part {first_url} is not a VPK (magic {bytes(head).hex()})"
                                )
                        crc = zlib.crc32(out, crc)
                        uncompressed_sha.update(out)
        tail = decoder.flush()
        if tail:
            written += len(tail)
            if written > expected_size:
                raise SyncError(
                    f"Decompressed tail for {first_url} exceeds declared size {expected_size}"
                )
            if len(head) < 4:
                need = 4 - len(head)
                head.extend(tail[:need])
            crc = zlib.crc32(tail, crc)
            uncompressed_sha.update(tail)
        if not decoder.eof:
            raise SyncError(f"Truncated raw deflate stream for {first_url}")
    except zlib.error as err:
        raise SyncError(f"Deflate error for {first_url}: {err}") from err

    if bytes(head) != VPK_MAGIC:
        raise SyncError(f"Decompressed part {first_url} lacks VPK magic")
    if written != expected_size:
        raise SyncError(
            f"Decompressed size mismatch for {first_url}: got {written}, expected {expected_size}"
        )
    crc_u32 = crc & 0xFFFFFFFF
    if crc_u32 != expected_crc:
        raise SyncError(
            f"CRC32 mismatch for {first_url}: got {crc_u32:#x}, expected {expected_crc:#x}"
        )

    uncompressed_digest = uncompressed_sha.hexdigest().lower()
    if expected_sha256 is not None and uncompressed_digest != expected_sha256.lower():
        raise SyncError(
            f"Uncompressed SHA-256 mismatch for {first_url}: got {uncompressed_digest}, expected {expected_sha256.lower()}"
        )
    want_prefix = url_sha_prefix(first_url)
    if want_prefix is not None and not uncompressed_digest.startswith(want_prefix):
        raise SyncError(
            f"Uncompressed SHA-256 {uncompressed_digest} does not start with {want_prefix} ({first_url})"
        )

    return uncompressed_digest, piece_records


def compute_parts_sha256(piece_digests: list[tuple[str, str]]) -> str:
    """Compute a deterministic hash over unique `(filename, compressed_sha256)` pairs."""
    unique = sorted(set(piece_digests))
    payload = "".join(f"{name}:{digest}\n" for name, digest in unique).encode("utf-8")
    return sha256_hex(payload)


def build_mirror_pack_data(
    raw_pack: dict[str, Any], mirror_repo: str, release_tag: str
) -> dict[str, Any]:
    """Return a copy of `raw_pack` with part URLs rewritten to GitHub release assets."""
    mirrored = copy.deepcopy(raw_pack)
    base = f"https://github.com/{mirror_repo}/releases/download/{release_tag}"
    for pak_obj in mirrored["files"].values():
        for part in pak_obj["parts"]:
            raw_urls = part["url"]
            if isinstance(raw_urls, str):
                filename = raw_urls.rsplit("/", 1)[-1]
                part["url"] = f"{base}/{filename}"
            else:
                part["url"] = [f"{base}/{u.rsplit('/', 1)[-1]}" for u in raw_urls]
    return mirrored


def format_sha256sums(entries: list[tuple[str, str]]) -> str:
    unique = sorted(set(entries), key=lambda item: item[0])
    return "".join(f"{digest}  {name}\n" for name, digest in unique)


def compute_site_tree_sha256(site_files: dict[str, bytes]) -> str:
    lines = [
        f"{sha256_hex(content)}  {relpath}\n"
        for relpath, content in sorted(site_files.items(), key=lambda item: item[0])
    ]
    return sha256_hex("".join(lines).encode("utf-8"))


def _build_opener() -> urllib.request.OpenerDirector:
    return urllib.request.build_opener(_SameOriginRedirectHandler(SITE_ORIGIN))


def http_get_bytes(url: str, *, max_bytes: int, opener: urllib.request.OpenerDirector | None = None) -> bytes:
    parsed = urllib.parse.urlsplit(url)
    origin = f"{parsed.scheme}://{parsed.netloc}".lower()
    if parsed.scheme != "https" or origin != SITE_ORIGIN:
        raise SyncError(f"Refused fetch outside {SITE_ORIGIN}: {url!r}")
    if parsed.username is not None or parsed.password is not None:
        raise SyncError(f"Refused URL with userinfo: {url!r}")

    active_opener = opener or _build_opener()
    last_err: Exception | None = None
    for attempt in range(1, HTTP_RETRIES + 1):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with active_opener.open(req, timeout=HTTP_TIMEOUT_SECS) as resp:
                status = getattr(resp, "status", 200)
                if status < 200 or status >= 300:
                    raise urllib.error.HTTPError(url, status, f"HTTP {status}", resp.headers, None)
                buf = bytearray()
                while True:
                    chunk = resp.read(256 * 1024)
                    if not chunk:
                        break
                    if len(buf) + len(chunk) > max_bytes:
                        raise SyncError(f"Response from {url} exceeded {max_bytes} byte limit")
                    buf.extend(chunk)
                return bytes(buf)
        except urllib.error.HTTPError as err:
            last_err = err
            if err.code not in (429, 500, 502, 503, 504) or attempt == HTTP_RETRIES:
                raise SyncError(f"Failed fetching {url}: HTTP {err.code}") from err
        except (urllib.error.URLError, TimeoutError, OSError) as err:
            last_err = err
            if attempt == HTTP_RETRIES:
                raise SyncError(f"Failed fetching {url}: {err}") from err
        time.sleep(min(2**attempt, 8))
    raise SyncError(f"Failed fetching {url}: {last_err}")


def http_download_file(
    url: str,
    dest: Path,
    *,
    max_bytes: int,
    opener: urllib.request.OpenerDirector | None = None,
) -> None:
    data = http_get_bytes(url, max_bytes=max_bytes, opener=opener)
    write_atomic(dest, data)


def extract_media_urls_from_pack(pack_data: dict[str, Any]) -> set[str]:
    urls: set[str] = set()

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            for k, v in node.items():
                if k in _MEDIA_KEYS and isinstance(v, str) and v.startswith("/"):
                    urls.add(v)
                else:
                    walk(v)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(pack_data)
    return urls


def extract_hpscene_assets(scene_js_text: str, page_dir: str = "/docs/hpbars/") -> set[str]:
    """Parse `var HpScene = {...}` from `scene.js` and return origin-relative asset URLs."""
    match = _HP_SCENE_RE.search(scene_js_text)
    if not match:
        return set()
    try:
        scene = json.loads(match.group(1))
    except json.JSONDecodeError as err:
        raise SyncError(f"Failed parsing HpScene JSON in scene.js: {err}") from err
    scene_dir = scene.get("dir", "scene/")
    if not isinstance(scene_dir, str):
        raise SyncError(f"Invalid HpScene.dir: {scene_dir!r}")
    base_dir = urllib.parse.urljoin(page_dir, scene_dir)
    assets: set[str] = set()

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for item in node:
                walk(item)
        elif isinstance(node, str):
            low = node.lower()
            if low.endswith((".webp", ".bin", ".png", ".jpg", ".jpeg", ".json")):
                assets.add(urllib.parse.urljoin(base_dir, node))

    walk(scene)
    return assets


def _should_skip_ref(raw_ref: str) -> bool:
    stripped = raw_ref.strip()
    if not stripped or stripped.startswith(("#", "mailto:", "tel:", "data:", "javascript:", "blob:")):
        return True
    if stripped.startswith(("http://", "https://", "//")):
        return True
    if "*" in stripped:
        return True
    return False


def _is_internal_asset_ref(clean_path: str) -> bool:
    if clean_path.startswith("/cdn-cgi/") or clean_path.startswith("/dl/pack/"):
        return False
    ext = Path(clean_path).suffix.lower()
    return ext in _STATIC_EXTS


def _is_internal_docs_page(clean_path: str) -> bool:
    return (
        clean_path.startswith("/docs/")
        and clean_path.endswith("/")
        and not clean_path.startswith("/cdn-cgi/")
        and "*" not in clean_path
    )


def collect_site_snapshot(
    pack_data: dict[str, Any],
    *,
    homepage_raw: bytes,
    fetch_fn: Callable[[str, int], bytes],
) -> dict[str, bytes]:
    """Fetch and normalize all seed pages, discovered docs pages, and static assets."""
    site_files: dict[str, bytes] = {}
    fetched_clean_paths: set[str] = set()
    page_queue: list[str] = list(SEED_PAGES)
    seen_pages: set[str] = set()
    asset_queue: list[tuple[str, str]] = []  # (fetch_path, page_context)
    queued_assets: set[str] = set()

    def enqueue_asset(raw_ref: str, base_url: str) -> None:
        if _should_skip_ref(raw_ref):
            return
        resolved = urllib.parse.urljoin(base_url, raw_ref.strip())
        if resolved.startswith(("http://", "https://")):
            parsed_abs = urllib.parse.urlsplit(resolved)
            if f"{parsed_abs.scheme}://{parsed_abs.netloc}".lower() != SITE_ORIGIN:
                return
            resolved = parsed_abs.path + (f"?{parsed_abs.query}" if parsed_abs.query else "")
        fetch_path, clean_path = validate_site_rel_url(resolved, allow_query=True)
        if clean_path.startswith("/cdn-cgi/") or clean_path.startswith("/dl/pack/"):
            return
        if _is_internal_docs_page(clean_path):
            if clean_path not in seen_pages and clean_path not in page_queue:
                page_queue.append(clean_path)
            return
        if clean_path == "/":
            return
        if _is_internal_asset_ref(clean_path) and clean_path not in queued_assets:
            queued_assets.add(clean_path)
            asset_queue.append((fetch_path, clean_path))

    for media_url in sorted(extract_media_urls_from_pack(pack_data)):
        enqueue_asset(media_url, "/")

    while page_queue:
        page_path = page_queue.pop(0)
        if page_path in seen_pages:
            continue
        seen_pages.add(page_path)
        raw_bytes = homepage_raw if page_path == "/" else fetch_fn(page_path, MAX_HTML_BYTES)
        html_text = normalize_html(raw_bytes.decode("utf-8"))
        relpath = site_path_to_relpath(page_path).as_posix()
        site_files[relpath] = html_text.encode("utf-8")
        fetched_clean_paths.add(page_path)

        for match in _HTML_ATTR_RE.finditer(html_text):
            enqueue_asset(match.group(1), page_path)
        for match in _JS_ROOT_ASSET_RE.finditer(html_text):
            enqueue_asset(match.group(1), page_path)

    while asset_queue:
        fetch_path, clean_path = asset_queue.pop(0)
        if clean_path in fetched_clean_paths:
            continue
        data = fetch_fn(fetch_path, MAX_ASSET_BYTES)
        fetched_clean_paths.add(clean_path)
        relpath = site_path_to_relpath(clean_path).as_posix()
        site_files[relpath] = data

        ext = Path(clean_path).suffix.lower()
        if ext == ".css":
            css_text = data.decode("utf-8", errors="replace")
            for match in _CSS_URL_RE.finditer(css_text):
                enqueue_asset(match.group(1), clean_path)
            for match in _JS_ROOT_ASSET_RE.finditer(css_text):
                enqueue_asset(match.group(1), clean_path)
        elif ext in (".js", ".mjs"):
            js_text = data.decode("utf-8", errors="replace")
            for match in _JS_ROOT_ASSET_RE.finditer(js_text):
                enqueue_asset(match.group(1), clean_path)
            if clean_path == "/docs/hpbars/scene.js":
                for scene_asset in sorted(extract_hpscene_assets(js_text, "/docs/hpbars/")):
                    enqueue_asset(scene_asset, "/docs/hpbars/")

    return site_files


def _load_json_if_exists(path: Path) -> dict[str, Any] | None:
    if not path.is_file():
        return None
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise SyncError(f"Expected JSON object in {path}")
    return data


def _parts_match_previous(
    collected_parts: list[dict[str, Any]], prev_manifest: dict[str, Any] | None
) -> bool:
    if not prev_manifest or not prev_manifest.get("release_tag"):
        return False
    prev_parts = prev_manifest.get("parts")
    if not isinstance(prev_parts, list) or len(prev_parts) != len(collected_parts):
        return False

    def key_cur(p: dict[str, Any]) -> tuple[Any, ...]:
        return (
            p["pak"],
            p["name"],
            p["size"],
            p["csize"],
            p["crc"],
            p["sha256"],
            tuple(piece["source_url"] for piece in p["pieces"]),
        )

    def key_prev(p: dict[str, Any]) -> tuple[Any, ...]:
        pieces = p.get("pieces") or []
        return (
            p.get("pak"),
            p.get("name"),
            p.get("size"),
            p.get("csize"),
            p.get("crc"),
            p.get("uncompressed_sha256"),
            tuple(piece.get("source_url") for piece in pieces),
        )

    cur_sorted = sorted(collected_parts, key=key_cur)
    prev_sorted = sorted(prev_parts, key=key_prev)
    for cur, prev in zip(cur_sorted, prev_sorted):
        if key_cur(cur) != key_prev(prev):
            return False
        if not prev.get("uncompressed_sha256"):
            return False
        for piece in prev.get("pieces", []):
            if not piece.get("sha256") or not piece.get("size"):
                return False
    return True


def _enhanced_entries(enhanced_obj: dict[str, Any]) -> list[dict[str, Any]]:
    hud_obj = enhanced_obj.get("hud")
    if not isinstance(hud_obj, dict):
        return []
    entries: list[dict[str, Any]] = []
    if isinstance(hud_obj.get("default"), dict):
        entries.append(hud_obj["default"])
    variants = hud_obj.get("variants")
    if isinstance(variants, dict):
        for k in sorted(variants):
            if isinstance(variants[k], dict):
                entries.append(variants[k])
    return entries


def _enhanced_entry_valid(entry: Any, expected_pak: str, expected_crc: int) -> bool:
    if not isinstance(entry, dict):
        return False
    if entry.get("upstream_pak") != expected_pak or entry.get("upstream_crc") != expected_crc:
        return False
    parts = entry.get("parts")
    if not isinstance(parts, list) or len(parts) != 1:
        return False
    part = parts[0]
    if not isinstance(part, dict) or not part.get("uncompressed_sha256"):
        return False
    pieces = part.get("pieces")
    if not isinstance(pieces, list) or not pieces:
        return False
    return all(
        isinstance(piece, dict) and piece.get("sha256") and piece.get("size") and piece.get("filename")
        for piece in pieces
    )


def _enhanced_matches_previous(
    pack_data: dict[str, Any],
    prev_enhanced: dict[str, Any] | None,
    patches_sha256: str,
    mirror_repo: str,
) -> bool:
    if not prev_enhanced or not prev_enhanced.get("release_tag"):
        return False
    if prev_enhanced.get("schema") != SCHEMA_VERSION:
        return False
    if prev_enhanced.get("game") != pack_data.get("game"):
        return False
    if prev_enhanced.get("mirror_repo") != mirror_repo:
        return False
    if prev_enhanced.get("patches_sha256") != patches_sha256:
        return False

    hud_base = next(
        (b for b in pack_data.get("base", []) if isinstance(b, dict) and b.get("id") == "hud"),
        None,
    )
    if not isinstance(hud_base, dict):
        return False
    files = pack_data.get("files") or {}
    hud_obj = prev_enhanced.get("hud")
    if not isinstance(hud_obj, dict):
        return False

    def_pak = hud_base.get("pak")
    if not isinstance(def_pak, str) or def_pak not in files:
        return False
    def_parts = files[def_pak].get("parts") or []
    if len(def_parts) != 1:
        return False
    if not _enhanced_entry_valid(hud_obj.get("default"), def_pak, def_parts[0]["crc"]):
        return False

    expected_variants = hud_base.get("variants") or {}
    prev_variants = hud_obj.get("variants")
    if not isinstance(prev_variants, dict) or set(expected_variants) != set(prev_variants):
        return False
    for flag, pak_name in expected_variants.items():
        if not isinstance(pak_name, str) or pak_name not in files:
            return False
        v_parts = files[pak_name].get("parts") or []
        if len(v_parts) != 1:
            return False
        if not _enhanced_entry_valid(prev_variants.get(flag), pak_name, v_parts[0]["crc"]):
            return False
    return True


def _apply_site_tree(site_dir: Path, site_files: dict[str, bytes]) -> bool:
    """Write changed files under `site_dir` and prune stale files. Return True if anything changed."""
    changed = False
    site_dir.mkdir(parents=True, exist_ok=True)
    expected_paths = {site_dir / rel for rel in site_files}

    # Prune stale files before/after writing.
    for existing in sorted(site_dir.rglob("*"), reverse=True):
        if existing.is_file() and existing not in expected_paths:
            existing.unlink()
            changed = True
        elif existing.is_dir():
            try:
                existing.rmdir()
            except OSError:
                pass

    for rel, content in sorted(site_files.items()):
        if write_atomic(site_dir / rel, content):
            changed = True

    return changed


def sync_mirror(
    *,
    repo_dir: Path,
    parts_dir: Path,
    mirror_repo: str,
    patches_dir: Path | None = None,
    fetched_date: str | None = None,
    force_download: bool = False,
    force_release: bool = False,
    public_key_b64: str = PINNED_PUBLIC_KEY_B64,
    sig_retry_delay: float = DEFAULT_SIG_RETRY_DELAY_SECS,
    sleep_fn: Callable[[float], None] = time.sleep,
    fetch_fn: Callable[[str, int], bytes] | None = None,
    download_fn: Callable[[str, Path, int], None] | None = None,
) -> dict[str, Any]:
    opener = _build_opener()
    active_fetch = fetch_fn or (
        lambda path, limit: http_get_bytes(f"{SITE_ORIGIN}{path}", max_bytes=limit, opener=opener)
    )
    active_download = download_fn or (
        lambda path, dest, limit: http_download_file(
            f"{SITE_ORIGIN}{path}", dest, max_bytes=limit, opener=opener
        )
    )

    today = fetched_date or dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    data_dir = repo_dir / "data"
    site_dir = repo_dir / "site"
    active_patches_dir = patches_dir if patches_dir is not None else (repo_dir / "patches")
    patches_active = vpk_patch.has_active_patches(active_patches_dir)
    enhanced_active = vpk_patch.has_enhanced_hud_patch(active_patches_dir)
    enhanced_patches_sha = (
        vpk_patch.compute_patch_dir_sha256(active_patches_dir / vpk_patch.ENHANCED_HUD_DIR_NAME)
        if enhanced_active
        else ""
    )

    prev_meta = _load_json_if_exists(data_dir / "meta.json")
    prev_manifest = _load_json_if_exists(data_dir / "manifest.json")
    prev_enhanced = _load_json_if_exists(data_dir / "enhanced.json")
    prev_pack = _load_json_if_exists(data_dir / "pack-data.json")

    raw_pack_bytes, raw_sig_bytes, pack_data = fetch_verified_pack_feed(
        active_fetch,
        public_key_b64=public_key_b64,
        sig_retry_delay=sig_retry_delay,
        sleep_fn=sleep_fn,
    )
    source_sha256 = sha256_hex(raw_pack_bytes)
    game = pack_data["game"]
    revision = pack_data["revision"]
    sig_out_bytes: bytes | None = raw_sig_bytes

    prev_revision: Any = None
    if prev_meta is not None and "revision" in prev_meta:
        prev_revision = prev_meta.get("revision")
    elif prev_pack is not None and "revision" in prev_pack:
        prev_revision = prev_pack.get("revision")
    if isinstance(prev_revision, int) and not isinstance(prev_revision, bool) and revision < prev_revision:
        raise SyncError(
            f"Refused older pack-data revision {revision} < previous {prev_revision}"
        )

    homepage_raw = active_fetch("/", MAX_HTML_BYTES)

    collected_parts = collect_pack_parts(pack_data)
    enhanced_unchanged = (not enhanced_active and prev_enhanced is None) or (
        enhanced_active
        and _enhanced_matches_previous(pack_data, prev_enhanced, enhanced_patches_sha, mirror_repo)
    )
    parts_unchanged = (
        not force_download
        and not patches_active
        and enhanced_unchanged
        and prev_manifest is not None
        and prev_manifest.get("mirror_repo") == mirror_repo
        and _parts_match_previous(collected_parts, prev_manifest)
    )

    enhanced_obj: dict[str, Any] | None = None
    if parts_unchanged and prev_manifest is not None:
        release_tag = str(prev_manifest["release_tag"])
        parts_sha256 = str(prev_manifest["parts_sha256"])
        manifest_parts = copy.deepcopy(prev_manifest["parts"])
        if enhanced_active and prev_enhanced is not None:
            enhanced_obj = copy.deepcopy(prev_enhanced)
        release_needed = force_release
    else:
        parts_dir.mkdir(parents=True, exist_ok=True)
        unique_downloads: dict[str, str] = {}
        for part in collected_parts:
            for piece in part["pieces"]:
                unique_downloads[piece["filename"]] = piece["source_url"]

        for filename, source_url in sorted(unique_downloads.items()):
            active_download(source_url, parts_dir / filename, MAX_PART_BYTES)

        if patches_active:
            pack_data, modified = vpk_patch.apply_pak_patches(
                pack_data, parts_dir, active_patches_dir
            )
            if modified:
                raw_pack_bytes = json.dumps(
                    pack_data, separators=(",", ":"), ensure_ascii=False
                ).encode("utf-8")
                source_sha256 = sha256_hex(raw_pack_bytes)
                sig_out_bytes = None
                collected_parts = collect_pack_parts(pack_data)

        piece_digests: list[tuple[str, str]] = []
        verified_parts: list[dict[str, Any]] = []
        for part in collected_parts:
            piece_paths = [parts_dir / piece["filename"] for piece in part["pieces"]]
            uncompressed_sha, piece_records = verify_part_pieces(
                piece_paths,
                expected_size=part["size"],
                expected_csize=part["csize"],
                expected_crc=part["crc"],
                expected_sha256=part["sha256"],
                first_url=part["pieces"][0]["source_url"],
            )
            for rec in piece_records:
                piece_digests.append((rec["filename"], rec["sha256"]))
            verified_parts.append(
                {
                    "pak": part["pak"],
                    "name": part["name"],
                    "size": part["size"],
                    "csize": part["csize"],
                    "crc": part["crc"],
                    "uncompressed_sha256": uncompressed_sha,
                    "pieces": [
                        {
                            "source_url": src["source_url"],
                            "filename": src["filename"],
                            "size": rec["size"],
                            "sha256": rec["sha256"],
                        }
                        for src, rec in zip(part["pieces"], piece_records)
                    ],
                }
            )

        if enhanced_active:
            built_enhanced = vpk_patch.build_enhanced_hud_paks(
                pack_data, parts_dir, active_patches_dir
            )
            for entry in _enhanced_entries(built_enhanced):
                part = entry["parts"][0]
                piece_paths = [parts_dir / piece["filename"] for piece in part["pieces"]]
                uncompressed_sha, piece_records = verify_part_pieces(
                    piece_paths,
                    expected_size=part["size"],
                    expected_csize=part["csize"],
                    expected_crc=part["crc"],
                    expected_sha256=part["uncompressed_sha256"],
                    first_url=part["pieces"][0]["source_url"],
                )
                if uncompressed_sha != part["uncompressed_sha256"]:
                    raise SyncError(
                        f"Enhanced HUD uncompressed SHA mismatch for {entry['upstream_pak']}"
                    )
                for expected_piece, rec in zip(part["pieces"], piece_records):
                    if expected_piece["sha256"] != rec["sha256"]:
                        raise SyncError(
                            f"Enhanced HUD compressed SHA mismatch for {expected_piece['filename']}"
                        )
                    piece_digests.append((rec["filename"], rec["sha256"]))

            enhanced_fetched = today
            if (
                enhanced_unchanged
                and prev_enhanced is not None
                and isinstance(prev_enhanced.get("fetched"), str)
                and prev_enhanced["fetched"]
            ):
                enhanced_fetched = prev_enhanced["fetched"]
            enhanced_obj = {
                "schema": SCHEMA_VERSION,
                "game": game,
                "fetched": enhanced_fetched,
                "mirror_repo": mirror_repo,
                "release_tag": "",
                "patches_sha256": built_enhanced["patches_sha256"],
                "enhancements": built_enhanced["enhancements"],
                "hud": built_enhanced["hud"],
            }

        parts_sha256 = compute_parts_sha256(piece_digests)
        release_tag = f"packs-b{game}-{parts_sha256[:8]}"
        release_base = f"https://github.com/{mirror_repo}/releases/download/{release_tag}"
        for part in verified_parts:
            for piece in part["pieces"]:
                piece["release_url"] = f"{release_base}/{piece['filename']}"
        if enhanced_obj is not None:
            enhanced_obj["release_tag"] = release_tag
            for entry in _enhanced_entries(enhanced_obj):
                for part in entry["parts"]:
                    for piece in part["pieces"]:
                        piece["release_url"] = f"{release_base}/{piece['filename']}"
        manifest_parts = verified_parts
        prev_tag = prev_manifest.get("release_tag") if prev_manifest else None
        release_needed = force_release or (prev_tag != release_tag)

    # Fetch and normalize the complete static site snapshot before writing to disk.
    site_files = collect_site_snapshot(pack_data, homepage_raw=homepage_raw, fetch_fn=active_fetch)
    site_tree_sha256 = compute_site_tree_sha256(site_files)
    site_total_bytes = sum(len(b) for b in site_files.values())

    preserved_fetched = today
    if (
        prev_meta is not None
        and prev_meta.get("source_sha256") == source_sha256
        and isinstance(prev_meta.get("fetched"), str)
        and prev_meta["fetched"]
    ):
        preserved_fetched = prev_meta["fetched"]

    mirror_pack = build_mirror_pack_data(pack_data, mirror_repo, release_tag)
    options_obj = {k: v for k, v in pack_data.items() if k != "gameinfo"}

    mirror_pack_bytes = (json.dumps(mirror_pack, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    options_bytes = (json.dumps(options_obj, indent=1, ensure_ascii=False) + "\n").encode("utf-8")
    gameinfo_bytes = pack_data["gameinfo"].encode("utf-8")

    public_key_bytes = public_key_b64.strip().encode("ascii")

    meta_obj = {
        "schema": SCHEMA_VERSION,
        "game": game,
        "revision": revision,
        "fetched": preserved_fetched,
        "source": f"{SITE_ORIGIN}{PACK_FEED_PATH}",
        "source_sha256": source_sha256,
        "mirror_repo": mirror_repo,
        "release_tag": release_tag,
    }
    meta_bytes = (json.dumps(meta_obj, indent=2) + "\n").encode("utf-8")

    manifest_obj = {
        "schema": SCHEMA_VERSION,
        "game": game,
        "revision": revision,
        "fetched": preserved_fetched,
        "source": f"{SITE_ORIGIN}{PACK_FEED_PATH}",
        "source_sha256": source_sha256,
        "mirror_repo": mirror_repo,
        "release_tag": release_tag,
        "parts_sha256": parts_sha256,
        "parts": manifest_parts,
        "site": {
            "file_count": len(site_files),
            "total_bytes": site_total_bytes,
            "tree_sha256": site_tree_sha256,
        },
    }
    manifest_bytes = (json.dumps(manifest_obj, indent=2) + "\n").encode("utf-8")

    sum_entries: list[tuple[str, str]] = [
        ("gameinfo.gi", sha256_hex(gameinfo_bytes)),
        ("manifest.json", sha256_hex(manifest_bytes)),
        ("meta.json", sha256_hex(meta_bytes)),
        ("options.json", sha256_hex(options_bytes)),
        ("pack-data.json", source_sha256),
        ("pack-data.mirror.json", sha256_hex(mirror_pack_bytes)),
        ("public-key.txt", sha256_hex(public_key_bytes)),
    ]
    for part in manifest_parts:
        for piece in part["pieces"]:
            sum_entries.append((piece["filename"], piece["sha256"]))

    write_files: list[tuple[str, bytes]] = [
        ("pack-data.json", raw_pack_bytes),
        ("pack-data.mirror.json", mirror_pack_bytes),
        ("public-key.txt", public_key_bytes),
        ("options.json", options_bytes),
        ("gameinfo.gi", gameinfo_bytes),
        ("meta.json", meta_bytes),
        ("manifest.json", manifest_bytes),
    ]
    if sig_out_bytes is not None:
        sum_entries.append(("pack-data.json.sig", sha256_hex(sig_out_bytes)))
        write_files.append(("pack-data.json.sig", sig_out_bytes))
    if enhanced_obj is not None:
        enhanced_bytes = (json.dumps(enhanced_obj, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
        sum_entries.append(("enhanced.json", sha256_hex(enhanced_bytes)))
        for entry in _enhanced_entries(enhanced_obj):
            for part in entry.get("parts", []):
                for piece in part.get("pieces", []):
                    sum_entries.append((piece["filename"], piece["sha256"]))
        write_files.append(("enhanced.json", enhanced_bytes))

    sha256sums_bytes = format_sha256sums(sum_entries).encode("utf-8")
    write_files.append(("SHA256SUMS", sha256sums_bytes))

    data_changed = False
    for rel_name, payload in write_files:
        if write_atomic(data_dir / rel_name, payload):
            data_changed = True
    if sig_out_bytes is None and (data_dir / "pack-data.json.sig").is_file():
        (data_dir / "pack-data.json.sig").unlink()
        data_changed = True
    if enhanced_obj is None and (data_dir / "enhanced.json").is_file():
        (data_dir / "enhanced.json").unlink()
        data_changed = True

    site_changed = _apply_site_tree(site_dir, site_files)

    return {
        "game": game,
        "revision": revision,
        "release_tag": release_tag,
        "release_needed": release_needed,
        "source_sha256": source_sha256,
        "parts_sha256": parts_sha256,
        "parts_count": len(manifest_parts),
        "site_file_count": len(site_files),
        "site_total_bytes": site_total_bytes,
        "pack_changed": data_changed,
        "site_changed": site_changed,
    }


def verify_mirror(
    *,
    repo_dir: Path,
    parts_dir: Path | None = None,
    public_key_b64: str = PINNED_PUBLIC_KEY_B64,
) -> dict[str, Any]:
    """Verify consistency of `data/`, signature, `SHA256SUMS`, `site/`, and optionally `.z` binaries."""
    data_dir = repo_dir / "data"
    site_dir = repo_dir / "site"
    required = [
        "pack-data.json",
        "pack-data.mirror.json",
        "public-key.txt",
        "options.json",
        "gameinfo.gi",
        "meta.json",
        "manifest.json",
        "SHA256SUMS",
    ]
    for name in required:
        if not (data_dir / name).is_file():
            raise SyncError(f"Missing required data file: {data_dir / name}")

    raw_pack_bytes = (data_dir / "pack-data.json").read_bytes()
    pub_key_text = (data_dir / "public-key.txt").read_text(encoding="utf-8").strip()
    if pub_key_text != public_key_b64.strip():
        raise SyncError("data/public-key.txt does not match pinned public key")

    sig_path = data_dir / "pack-data.json.sig"
    has_sig = sig_path.is_file()
    if has_sig:
        verify_pack_signature(raw_pack_bytes, sig_path.read_bytes(), public_key_b64=public_key_b64)
    elif not vpk_patch.has_active_patches(repo_dir / "patches"):
        raise SyncError(f"Missing required data file: {sig_path}")

    pack_data = json.loads(raw_pack_bytes.decode("utf-8"))
    validate_pack_data(pack_data)

    mirror_pack = json.loads((data_dir / "pack-data.mirror.json").read_text(encoding="utf-8"))
    validate_pack_data(mirror_pack)
    options_data = json.loads((data_dir / "options.json").read_text(encoding="utf-8"))
    gameinfo_text = (data_dir / "gameinfo.gi").read_text(encoding="utf-8")
    meta = json.loads((data_dir / "meta.json").read_text(encoding="utf-8"))
    manifest = json.loads((data_dir / "manifest.json").read_text(encoding="utf-8"))

    source_sha256 = sha256_hex(raw_pack_bytes)
    if meta.get("source_sha256") != source_sha256 or manifest.get("source_sha256") != source_sha256:
        raise SyncError("source_sha256 mismatch across pack-data.json, meta.json, and manifest.json")
    if meta.get("game") != pack_data["game"] or manifest.get("game") != pack_data["game"]:
        raise SyncError("game build mismatch across pack-data.json, meta.json, and manifest.json")
    if meta.get("revision") != pack_data["revision"] or manifest.get("revision") != pack_data["revision"]:
        raise SyncError("revision mismatch across pack-data.json, meta.json, and manifest.json")
    if meta.get("release_tag") != manifest.get("release_tag"):
        raise SyncError("release_tag mismatch between meta.json and manifest.json")
    if gameinfo_text != pack_data["gameinfo"]:
        raise SyncError("data/gameinfo.gi does not match pack-data.json gameinfo")
    if options_data != {k: v for k, v in pack_data.items() if k != "gameinfo"}:
        raise SyncError("data/options.json does not match pack-data.json without gameinfo")

    expected_mirror = build_mirror_pack_data(
        pack_data, str(manifest["mirror_repo"]), str(manifest["release_tag"])
    )
    if mirror_pack != expected_mirror:
        raise SyncError("data/pack-data.mirror.json does not match expected mirror rewrite")

    # Verify SHA256SUMS entries against data files and manifest part records.
    sums_lines = (data_dir / "SHA256SUMS").read_text(encoding="utf-8").splitlines()
    sums_map: dict[str, str] = {}
    for line in sums_lines:
        if not line.strip():
            continue
        parts = line.split("  ", 1)
        if len(parts) != 2 or len(parts[0]) != 64:
            raise SyncError(f"Malformed SHA256SUMS line: {line!r}")
        sums_map[parts[1]] = parts[0]

    sum_checked_files = [
        "pack-data.json",
        "pack-data.mirror.json",
        "public-key.txt",
        "options.json",
        "gameinfo.gi",
        "meta.json",
        "manifest.json",
    ]
    if has_sig:
        sum_checked_files.append("pack-data.json.sig")
    for fname in sum_checked_files:
        actual = sha256_file(data_dir / fname)
        if sums_map.get(fname) != actual:
            raise SyncError(f"SHA256SUMS mismatch for {fname}")

    manifest_parts = manifest.get("parts") or []
    collected = collect_pack_parts(pack_data)
    if len(manifest_parts) != len(collected):
        raise SyncError("manifest.json parts count does not match pack-data.json")
    collected_by_key = {(p["pak"], p["name"]): p for p in collected}

    piece_digests: list[tuple[str, str]] = []
    for part in manifest_parts:
        key = (part.get("pak"), part.get("name"))
        expected_part = collected_by_key.get(key)
        if expected_part is None or part.get("uncompressed_sha256") != expected_part["sha256"]:
            raise SyncError(f"manifest.json uncompressed_sha256 mismatch for {key!r}")
        for piece in part.get("pieces", []):
            fname = piece["filename"]
            if sums_map.get(fname) != piece["sha256"]:
                raise SyncError(f"SHA256SUMS mismatch for part piece {fname}")
            piece_digests.append((fname, piece["sha256"]))

    enhanced_path = data_dir / "enhanced.json"
    enhanced_obj: dict[str, Any] | None = None
    if enhanced_path.is_file():
        enhanced_obj = json.loads(enhanced_path.read_text(encoding="utf-8"))
        if not isinstance(enhanced_obj, dict):
            raise SyncError("Expected JSON object in data/enhanced.json")
        if enhanced_obj.get("schema") != SCHEMA_VERSION:
            raise SyncError("Unsupported schema in data/enhanced.json")
        if enhanced_obj.get("game") != pack_data["game"]:
            raise SyncError("game build mismatch in data/enhanced.json")
        if enhanced_obj.get("release_tag") != manifest.get("release_tag"):
            raise SyncError("release_tag mismatch between data/enhanced.json and manifest.json")
        actual_enh = sha256_file(enhanced_path)
        if sums_map.get("enhanced.json") != actual_enh:
            raise SyncError("SHA256SUMS mismatch for enhanced.json")
        for entry in _enhanced_entries(enhanced_obj):
            for part in entry.get("parts", []):
                for piece in part.get("pieces", []):
                    fname = piece["filename"]
                    if sums_map.get(fname) != piece["sha256"]:
                        raise SyncError(f"SHA256SUMS mismatch for enhanced piece {fname}")
                    piece_digests.append((fname, piece["sha256"]))

    if compute_parts_sha256(piece_digests) != manifest.get("parts_sha256"):
        raise SyncError("parts_sha256 mismatch in manifest.json")

    # Verify site tree hash.
    if not site_dir.is_dir():
        raise SyncError(f"Missing site directory: {site_dir}")
    site_files: dict[str, bytes] = {}
    for path in sorted(site_dir.rglob("*")):
        if path.is_file():
            rel = path.relative_to(site_dir).as_posix()
            site_files[rel] = path.read_bytes()
    site_meta = manifest.get("site") or {}
    if site_meta.get("file_count") != len(site_files):
        raise SyncError(
            f"site file_count mismatch: manifest={site_meta.get('file_count')}, disk={len(site_files)}"
        )
    if site_meta.get("tree_sha256") != compute_site_tree_sha256(site_files):
        raise SyncError("site tree_sha256 mismatch")

    verified_parts = 0
    if parts_dir is not None:
        for part in manifest_parts:
            piece_paths = [parts_dir / piece["filename"] for piece in part["pieces"]]
            uncompressed_sha, piece_records = verify_part_pieces(
                piece_paths,
                expected_size=part["size"],
                expected_csize=part["csize"],
                expected_crc=part["crc"],
                expected_sha256=part["uncompressed_sha256"],
                first_url=part["pieces"][0]["source_url"],
            )
            if uncompressed_sha != part["uncompressed_sha256"]:
                raise SyncError(f"Uncompressed SHA-256 mismatch for {part['pak']}")
            for expected_piece, actual_piece in zip(part["pieces"], piece_records):
                if expected_piece["sha256"] != actual_piece["sha256"]:
                    raise SyncError(f"Compressed SHA-256 mismatch for {expected_piece['filename']}")
            verified_parts += 1
        if enhanced_obj is not None:
            for entry in _enhanced_entries(enhanced_obj):
                for part in entry.get("parts", []):
                    piece_paths = [parts_dir / piece["filename"] for piece in part["pieces"]]
                    uncompressed_sha, piece_records = verify_part_pieces(
                        piece_paths,
                        expected_size=part["size"],
                        expected_csize=part["csize"],
                        expected_crc=part["crc"],
                        expected_sha256=part["uncompressed_sha256"],
                        first_url=part["pieces"][0]["source_url"],
                    )
                    if uncompressed_sha != part["uncompressed_sha256"]:
                        raise SyncError(
                            f"Enhanced HUD uncompressed SHA-256 mismatch for {entry.get('upstream_pak')}"
                        )
                    for expected_piece, actual_piece in zip(part["pieces"], piece_records):
                        if expected_piece["sha256"] != actual_piece["sha256"]:
                            raise SyncError(
                                f"Enhanced HUD compressed SHA-256 mismatch for {expected_piece['filename']}"
                            )
                    verified_parts += 1

    return {
        "game": meta["game"],
        "revision": pack_data["revision"],
        "release_tag": meta["release_tag"],
        "site_file_count": len(site_files),
        "verified_parts": verified_parts,
    }


def _write_github_output(path: Path, values: dict[str, Any]) -> None:
    lines = []
    for k, v in values.items():
        if isinstance(v, bool):
            rendered = "true" if v else "false"
        else:
            rendered = str(v)
        lines.append(f"{k}={rendered}\n")
    with path.open("a", encoding="utf-8") as f:
        f.writelines(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="sync_complock.py")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sync_p = sub.add_parser("sync", help="Fetch, verify, and mirror deadlockconfig.com")
    sync_p.add_argument("--repo-dir", default=".")
    sync_p.add_argument("--parts-dir", required=True)
    sync_p.add_argument("--mirror-repo", default="baxter-society/complock")
    sync_p.add_argument("--patches-dir")
    sync_p.add_argument("--fetched-date")
    sync_p.add_argument("--force-download", action="store_true")
    sync_p.add_argument("--force-release", action="store_true")
    sync_p.add_argument("--sig-retry-delay", type=float, default=DEFAULT_SIG_RETRY_DELAY_SECS)
    sync_p.add_argument("--github-output")

    ver_p = sub.add_parser("verify", help="Verify mirrored data/, site/, and optional .z parts")
    ver_p.add_argument("--repo-dir", default=".")
    ver_p.add_argument("--parts-dir")

    args = parser.parse_args(argv)
    try:
        if args.cmd == "sync":
            res = sync_mirror(
                repo_dir=Path(args.repo_dir).resolve(),
                parts_dir=Path(args.parts_dir).resolve(),
                mirror_repo=args.mirror_repo,
                patches_dir=Path(args.patches_dir).resolve() if args.patches_dir else None,
                fetched_date=args.fetched_date,
                force_download=args.force_download,
                force_release=args.force_release,
                sig_retry_delay=args.sig_retry_delay,
            )
            if args.github_output:
                _write_github_output(Path(args.github_output), res)
            print(json.dumps(res, indent=2))
        elif args.cmd == "verify":
            res = verify_mirror(
                repo_dir=Path(args.repo_dir).resolve(),
                parts_dir=Path(args.parts_dir).resolve() if args.parts_dir else None,
            )
            print(json.dumps(res, indent=2))
        else:
            parser.error(f"Unknown command: {args.cmd}")
    except (SyncError, vpk_patch.VpkPatchError, OSError, json.JSONDecodeError, UnicodeDecodeError) as err:
        print(f"error: {err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
