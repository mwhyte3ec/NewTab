#!/usr/bin/env python3
# Copyright 2026 Michael Whyte
# Licensed under the Apache License, Version 2.0
"""Generate the 16, 32, 48, and 128 pixel toolbar / store icons.

The icons are checked into icons/ so the extension has no build step.
Re-run this script if you change the artwork:

    python scripts/make_icons.py

It uses only the Python standard library (a small PNG writer plus a
supersampled rasterizer) so it produces the same bytes on Windows
and Linux, without Pillow.
"""

from __future__ import annotations

import struct
import zlib
from pathlib import Path

# Deep teal rounded "window" with a warm paper page and a gold sun.
TEAL = (20, 54, 68, 255)
PAPER = (243, 237, 227, 255)
GOLD = (224, 180, 92, 255)
TRANSPARENT = (0, 0, 0, 0)

SIZES = (16, 32, 48, 128)
SUPERSAMPLE = 4


def repo_root() -> Path:
    """Return the repository root (the parent of scripts/)."""
    return Path(__file__).resolve().parent.parent


def write_png(path: Path, width: int, height: int, pixels: list[tuple[int, int, int, int]]) -> None:
    """Write an RGBA PNG using only the standard library.

    Args:
        path: Destination path.
        width: Image width in pixels.
        height: Image height in pixels.
        pixels: Row-major list of (r, g, b, a) tuples, length width*height.
    """
    raw = bytearray()
    for y in range(height):
        raw.append(0)  # filter: None
        for x in range(width):
            raw.extend(pixels[y * width + x])

    def chunk(tag: bytes, data: bytes) -> bytes:
        header = tag + data
        return (
            struct.pack(">I", len(data))
            + header
            + struct.pack(">I", zlib.crc32(header) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    payload = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )
    path.write_bytes(payload)


def _clamp(value: float, low: float, high: float) -> float:
    """Clamp `value` to the inclusive range [low, high]."""
    return low if value < low else high if value > high else value


def _coverage_round_rect(px: float, py: float, x0: float, y0: float, x1: float, y1: float, radius: float) -> float:
    """Return how much of a sample point sits inside a rounded rectangle.

    The value is 1 inside, 0 outside, and a short 0–1 falloff on the
    edge so the downsampled icon is not jagged.
    """
    # Signed distance to a rounded axis-aligned rectangle, then a
    # 1-pixel (in supersample space) smooth step.
    cx = _clamp(px, x0 + radius, x1 - radius)
    cy = _clamp(py, y0 + radius, y1 - radius)
    # For points already inside the inner (non-corner) box this is 0
    # after subtracting the radius of the inner box... We instead
    # compute distance to the rounded shape by:
    # Standard rounded-box signed distance (Inigo Quilez):
    # d = length(max(abs(p)-b+r, 0)) + min(max(d.x, d.y), 0) - r
    dx = abs(px - (x0 + x1) / 2) - (x1 - x0) / 2 + radius
    dy = abs(py - (y0 + y1) / 2) - (y1 - y0) / 2 + radius
    ox = max(dx, 0.0)
    oy = max(dy, 0.0)
    dist = (ox * ox + oy * oy) ** 0.5 + min(max(dx, dy), 0.0) - radius
    # Negative distance = inside. Smooth over ~1 supersample pixel.
    return _clamp(0.5 - dist, 0.0, 1.0)


def _coverage_circle(px: float, py: float, cx: float, cy: float, radius: float) -> float:
    """Return coverage of a disc centered at (cx, cy)."""
    dist = ((px - cx) ** 2 + (py - cy) ** 2) ** 0.5 - radius
    return _clamp(0.5 - dist, 0.0, 1.0)


def _blend(under: tuple[int, int, int, int], over: tuple[int, int, int, int], amount: float) -> tuple[int, int, int, int]:
    """Alpha-blend `over` onto `under` with a coverage of `amount`."""
    if amount <= 0:
        return under
    ao = (over[3] / 255.0) * amount
    if ao >= 1:
        return over
    au = under[3] / 255.0
    out_a = ao + au * (1.0 - ao)
    if out_a == 0:
        return TRANSPARENT

    def chan(u: int, o: int) -> int:
        return int(round((o * ao + u * au * (1.0 - ao)) / out_a))

    return (chan(under[0], over[0]), chan(under[1], over[1]), chan(under[2], over[2]), int(round(out_a * 255)))


def render_icon(size: int) -> list[tuple[int, int, int, int]]:
    """Rasterize one icon at `size` pixels, supersampled then averaged."""
    big = size * SUPERSAMPLE
    pixels = [TRANSPARENT] * (big * big)

    # Layout is expressed in the final pixel grid, then scaled up.
    margin = max(1.0, size / 16.0)
    radius = max(2.0, size / 5.0)
    page_inset = max(2.0, size / 8.0)
    page_top = max(3.0, size / 4.5)
    page_radius = max(1.0, radius / 2.0)
    sun_r = max(1.6, size / 7.0)
    scale = float(SUPERSAMPLE)

    x0, y0 = margin, margin
    x1, y1 = size - margin, size - margin
    px0, py0 = margin + page_inset, page_top
    px1, py1 = size - margin - page_inset, size - margin - page_inset
    sun_cx = size - margin - page_inset - sun_r - max(0.6, size / 18.0)
    sun_cy = page_top + sun_r + max(0.6, size / 18.0)

    for y in range(big):
        py = (y + 0.5) / scale
        for x in range(big):
            px = (x + 0.5) / scale
            color = TRANSPARENT
            color = _blend(color, TEAL, _coverage_round_rect(px, py, x0, y0, x1, y1, radius))
            color = _blend(color, PAPER, _coverage_round_rect(px, py, px0, py0, px1, py1, page_radius))
            color = _blend(color, GOLD, _coverage_circle(px, py, sun_cx, sun_cy, sun_r))
            pixels[y * big + x] = color

    # Box-filter down to the target size.
    out: list[tuple[int, int, int, int]] = []
    for y in range(size):
        for x in range(size):
            acc = [0, 0, 0, 0]
            for oy in range(SUPERSAMPLE):
                for ox in range(SUPERSAMPLE):
                    r, g, b, a = pixels[(y * SUPERSAMPLE + oy) * big + (x * SUPERSAMPLE + ox)]
                    acc[0] += r
                    acc[1] += g
                    acc[2] += b
                    acc[3] += a
            denom = SUPERSAMPLE * SUPERSAMPLE
            out.append((acc[0] // denom, acc[1] // denom, acc[2] // denom, acc[3] // denom))
    return out


def main() -> int:
    """Write all four icon sizes into icons/."""
    root = repo_root()
    dest = root / "icons"
    dest.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        path = dest / f"icon-{size}.png"
        write_png(path, size, size, render_icon(size))
        print(f"wrote {path} ({path.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
