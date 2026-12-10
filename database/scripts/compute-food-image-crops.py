#!/usr/bin/env python3
"""Precompute deterministic main-dish circular crop boxes for NIN food images.

Uses only Python 3 standard library and ffmpeg (no extra pip/npm packages).
Outputs normalized crop metadata keyed by NIN image pathname without modifying
database/data/Nutrition/vdd_mon_an.json.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

NIN_ORIGIN = "https://viendinhduong.vn"
NIN_IMAGE_PREFIX = "/storage/app/uploads/public/"
DEFAULT_INPUT = Path(__file__).resolve().parents[1] / "data" / "Nutrition" / "vdd_mon_an.json"
DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / "data" / "Nutrition" / "food_image_crops.json"

REQUEST_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
    "Referer": f"{NIN_ORIGIN}/vi/cong-cu-va-tien-ich/gia-tri-dinh-duong-thuc-pham",
    "Accept": "image/webp,image/png,image/jpeg,*/*",
}


def sha256_normalized(path: Path) -> str:
    text = path.read_bytes().decode("utf-8").replace("\r\n", "\n")
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def safe_nin_image_path(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    raw = value.strip()
    if raw.startswith(NIN_ORIGIN + NIN_IMAGE_PREFIX):
        raw = raw[len(NIN_ORIGIN):]
    if not raw.startswith(NIN_IMAGE_PREFIX) or raw.startswith("//") or "\\" in raw:
        return None
    parsed = urllib.parse.urlsplit(urllib.parse.urljoin(NIN_ORIGIN, raw))
    if f"{parsed.scheme}://{parsed.netloc}" != NIN_ORIGIN or not parsed.path.startswith(NIN_IMAGE_PREFIX):
        return None
    return parsed.path


def parse_ppm(ppm_bytes: bytes) -> tuple[int, int, bytes]:
    if not ppm_bytes.startswith(b"P6"):
        raise ValueError("Decoded image stream is not binary PPM (P6).")
    idx = 0
    length = len(ppm_bytes)
    tokens: list[str] = []
    while len(tokens) < 4:
        while idx < length and ppm_bytes[idx] in (9, 10, 13, 32):
            idx += 1
        if idx >= length:
            raise ValueError("Unexpected EOF while parsing PPM header.")
        if ppm_bytes[idx] == 35:  # '#'
            while idx < length and ppm_bytes[idx] != 10:
                idx += 1
            continue
        start = idx
        while idx < length and ppm_bytes[idx] not in (9, 10, 13, 32):
            idx += 1
        tokens.append(ppm_bytes[start:idx].decode("ascii"))
    if tokens[0] != "P6" or tokens[3] != "255":
        raise ValueError(f"Unsupported PPM header: {tokens}")
    # Exactly one whitespace byte separates maxval from raw pixel payload.
    idx += 1
    w = int(tokens[1])
    h = int(tokens[2])
    expected = w * h * 3
    payload = ppm_bytes[idx:idx + expected]
    if len(payload) < expected:
        raise ValueError(f"Truncated PPM payload: expected {expected} bytes, got {len(payload)}.")
    return w, h, payload


def decode_image_bytes(image_bytes: bytes) -> tuple[int, int, bytes]:
    if image_bytes.startswith(b"P6"):
        return parse_ppm(image_bytes)
    proc = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", "pipe:0", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "ppm", "-"],
        input=image_bytes,
        capture_output=True,
        check=True,
    )
    return parse_ppm(proc.stdout)


def decode_image_file(file_path: Path) -> tuple[int, int, bytes]:
    raw_head = file_path.read_bytes()[:4]
    if raw_head.startswith(b"P6"):
        return parse_ppm(file_path.read_bytes())
    proc = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(file_path), "-frames:v", "1", "-f", "image2pipe", "-vcodec", "ppm", "-"],
        capture_output=True,
        check=True,
    )
    return parse_ppm(proc.stdout)


def heuristic_crop(w: int, h: int) -> dict[str, object]:
    if w / max(1, h) >= 1.55:
        return {
            "width": w,
            "height": h,
            "cx": 0.27,
            "cy": 0.36,
            "diameterW": 0.48,
            "safe": [0.01, 0.03, 0.51, 0.65],
        }
    return {
        "width": w,
        "height": h,
        "cx": 0.5,
        "cy": 0.35,
        "diameterW": 0.58,
        "safe": [0.1, 0.02, 0.76, 0.65],
    }


def detect_main_dish_crop(w: int, h: int, px: bytes) -> dict[str, object]:
    if w <= 0 or h <= 0 or len(px) < w * h * 3:
        raise ValueError("Invalid RGB image dimensions or buffer.")

    gw = 160
    gh = max(60, round(gw * h / w))
    grid_rgb: list[list[tuple[int, int, int]]] = []
    for gy in range(gh):
        y = min(h - 1, int((gy + 0.5) * h / gh))
        row_offset = y * w * 3
        row: list[tuple[int, int, int]] = []
        for gx in range(gw):
            x = min(w - 1, int((gx + 0.5) * w / gw))
            i = row_offset + x * 3
            row.append((px[i], px[i + 1], px[i + 2]))
        grid_rgb.append(row)

    # 1. Trim outer dark/black screenshot bars.
    gx0, gx1 = 0, gw
    while gx0 < gx1 and sum(1 for gy in range(gh) if max(grid_rgb[gy][gx0]) < 24) / gh > 0.75:
        gx0 += 1
    while gx1 > gx0 and sum(1 for gy in range(gh) if max(grid_rgb[gy][gx1 - 1]) < 24) / gh > 0.75:
        gx1 -= 1
    gy0, gy1 = 0, gh
    eff_w = max(1, gx1 - gx0)
    while gy0 < gy1 and sum(1 for gx in range(gx0, gx1) if max(grid_rgb[gy0][gx]) < 24) / eff_w > 0.75:
        gy0 += 1
    while gy1 > gy0 and sum(1 for gx in range(gx0, gx1) if max(grid_rgb[gy1 - 1][gx]) < 24) / eff_w > 0.75:
        gy1 -= 1

    eff_w = max(1, gx1 - gx0)
    eff_h = max(1, gy1 - gy0)
    if eff_w < 8 or eff_h < 8:
        return heuristic_crop(w, h)

    # 2. Classify foreground dish pixels vs neutral white studio backdrop, cyan kcal pills, and lower footer bands.
    fg = [[False] * gw for _ in range(gh)]
    row_banner = [0.0] * gh
    row_nonwhite = [0.0] * gh
    footer_scan_start = gy0 + 0.55 * eff_h

    for gy in range(gy0, gy1):
        nw = 0
        ban = 0
        in_lower = gy >= footer_scan_start
        for gx in range(gx0, gx1):
            r, g, b = grid_rgb[gy][gx]
            max_c = max(r, g, b)
            min_c = min(r, g, b)
            is_white = (r > 242 and g > 242 and b > 242) or (min_c >= 235 and (max_c - min_c) <= 12)
            is_cyan_pill = b > 155 and r < 85 and (b - r) > 80
            is_pale_box = in_lower and (r >= 185 and g >= 215 and b <= 225 and (g - b) >= 16)
            is_color_ribbon = in_lower and (
                (g > 165 and b < 195 and (g - min(r, b)) > 45)
                or (r > 230 and 150 < g < 215 and b < 45)
                or (b > 115 and g > 85 and r < 35)
            )
            if not is_white:
                nw += 1
            if is_pale_box or is_color_ribbon:
                ban += 1
            # Keep green vegetables/herbs inside dishes intact above the footer band; only mask white backdrop,
            # cyan kcal pills, and pale-lime table fill.
            if not is_white and not is_cyan_pill and not is_pale_box:
                fg[gy][gx] = True
        row_nonwhite[gy] = nw / eff_w
        row_banner[gy] = ban / eff_w

    # 3. Detect footer cutoff row (full-width footer band/table in lower region or clean white separator above text).
    footer_gy = gy1
    band_start_gy = int(footer_scan_start)
    for gy in range(band_start_gy, gy1):
        if row_banner[gy] > 0.60 or row_nonwhite[gy] > 0.85:
            footer_gy = gy
            break

    mid_gy = int(gy0 + 0.48 * eff_h)
    seen_dish_rows = 0
    for gy in range(gy0, footer_gy):
        row_fg = sum(1 for gx in range(gx0, gx1) if fg[gy][gx]) / eff_w
        if row_fg > 0.06:
            seen_dish_rows += 1
        elif seen_dish_rows >= 8 and gy >= mid_gy and row_fg < 0.015:
            footer_gy = gy
            break

    if footer_gy <= gy0 + 4:
        return heuristic_crop(w, h)

    # 4. Morphological dilation (radius 1) + 8-connected components to locate main dish.
    closed = [[False] * gw for _ in range(footer_gy)]
    for gy in range(gy0, footer_gy):
        for gx in range(gx0, gx1):
            if fg[gy][gx]:
                for dy in (-1, 0, 1):
                    ny = gy + dy
                    if gy0 <= ny < footer_gy:
                        for dx in (-1, 0, 1):
                            nx = gx + dx
                            if gx0 <= nx < gx1:
                                closed[ny][nx] = True

    visited = [[False] * gw for _ in range(footer_gy)]
    components: list[tuple[int, int, int, int, int]] = []
    for gy in range(gy0, footer_gy):
        for gx in range(gx0, gx1):
            if closed[gy][gx] and not visited[gy][gx]:
                stack = [(gy, gx)]
                visited[gy][gx] = True
                area = 0
                minx = maxx = gx
                miny = maxy = gy
                sumx = 0
                sumy = 0
                while stack:
                    cy, cx = stack.pop()
                    if fg[cy][cx]:
                        area += 1
                        sumx += cx
                        sumy += cy
                        if cx < minx:
                            minx = cx
                        if cx > maxx:
                            maxx = cx
                        if cy < miny:
                            miny = cy
                        if cy > maxy:
                            maxy = cy
                    for dy in (-1, 0, 1):
                        ny = cy + dy
                        if gy0 <= ny < footer_gy:
                            for dx in (-1, 0, 1):
                                nx = cx + dx
                                if gx0 <= nx < gx1 and closed[ny][nx] and not visited[ny][nx]:
                                    visited[ny][nx] = True
                                    stack.append((ny, nx))
                if area >= 20:
                    cx_norm = (sumx / area + 0.5) / gw
                    cy_norm = (sumy / area + 0.5) / gh
                    if cx_norm > 0.72 and cy_norm > 0.52 and area < 0.08 * gw * gh:
                        continue
                    components.append((area, minx, miny, maxx, maxy))

    if not components:
        return heuristic_crop(w, h)

    components.sort(reverse=True)
    _, minx, miny, maxx, maxy = components[0]

    # 5. Wide multi-bowl valley split when a merged component is much wider than tall.
    continuous_wide = False
    best_cx_norm: float | None = None
    comp_bw_px = ((maxx - minx + 1) / gw) * w
    comp_bh_px = max(1.0, ((maxy - miny + 1) / gh) * h)
    if comp_bw_px / comp_bh_px > 1.65:
        span = maxx - minx + 1
        col_fg = [
            sum(1 for gy in range(miny, maxy + 1) if fg[gy][gx])
            for gx in range(minx, maxx + 1)
        ]
        max_col = max(col_fg) if col_fg else 0
        left_lim = int(0.22 * span)
        right_lim = max(left_lim + 1, span - int(0.20 * span))
        if max_col > 0 and right_lim > left_lim:
            valley_offset = min(range(left_lim, right_lim), key=lambda off: col_fg[off])
            if col_fg[valley_offset] < 0.30 * max_col:
                valley_x = minx + valley_offset
                left_area = sum(col_fg[:valley_offset])
                right_area = sum(col_fg[valley_offset + 1:])
                sub_x0, sub_x1 = (minx, valley_x - 1) if left_area >= right_area else (valley_x + 1, maxx)
                n_minx, n_maxx = sub_x1, sub_x0
                n_miny, n_maxy = maxy, miny
                found = False
                for gy in range(miny, maxy + 1):
                    for gx in range(sub_x0, sub_x1 + 1):
                        if fg[gy][gx]:
                            found = True
                            if gx < n_minx:
                                n_minx = gx
                            if gx > n_maxx:
                                n_maxx = gx
                            if gy < n_miny:
                                n_miny = gy
                            if gy > n_maxy:
                                n_maxy = gy
                if found:
                    minx, miny, maxx, maxy = n_minx, n_miny, n_maxx, n_maxy
            else:
                continuous_wide = True
                win_w = min(span, max(1, round((maxy - miny + 1) * 1.15 * (h / w) * (gw / gh))))
                cur = sum(col_fg[:win_w])
                best_sum = cur
                best_start = 0
                for start in range(1, span - win_w + 1):
                    cur += col_fg[start + win_w - 1] - col_fg[start - 1]
                    if cur > best_sum:
                        best_sum = cur
                        best_start = start
                best_cx_norm = (minx + best_start + win_w / 2.0) / gw

    # 6. Compute normalized safe bounds and circle viewport diameter.
    sx0 = max(gx0, minx - 2) / gw
    sy0 = max(gy0, miny - 2) / gh
    sx1 = min(gx1, maxx + 3) / gw
    sy1 = min(footer_gy, maxy + 2) / gh
    if sx1 <= sx0 or sy1 <= sy0:
        return heuristic_crop(w, h)

    bw_px = (sx1 - sx0) * w
    bh_px = (sy1 - sy0) * h
    cx = best_cx_norm if (continuous_wide and best_cx_norm is not None) else (sx0 + sx1) / 2.0
    cy = (sy0 + sy1) / 2.0

    if continuous_wide and bw_px > 1.65 * bh_px:
        diam_px = max(min(w, h) * 0.25, bh_px * 1.05)
    else:
        diam_px = max(min(w, h) * 0.25, max(bw_px * 0.94, bh_px * 1.02))

    diameter_w = max(0.08, min(2.5, diam_px / w))
    return {
        "width": w,
        "height": h,
        "cx": round(cx, 4),
        "cy": round(cy, 4),
        "diameterW": round(diameter_w, 4),
        "safe": [
            round(sx0, 4),
            round(sy0, 4),
            round(max(0.0001, sx1 - sx0), 4),
            round(max(0.0001, sy1 - sy0), 4),
        ],
    }


def fetch_and_analyze_path(image_path: str, timeout: float = 15.0, retries: int = 2) -> tuple[str, dict[str, object] | None, str | None]:
    url = f"{NIN_ORIGIN}{image_path}"
    last_error = "unknown error"
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers=REQUEST_HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = resp.read()
            w, h, px = decode_image_bytes(data)
            crop = detect_main_dish_crop(w, h, px)
            return image_path, crop, None
        except (urllib.error.URLError, TimeoutError, subprocess.CalledProcessError, ValueError, OSError) as exc:
            last_error = str(exc)
            if attempt < retries:
                time.sleep(0.35 * (attempt + 1))
    return image_path, None, last_error


def run_batch(input_path: Path, output_path: Path, workers: int, force: bool, overwrite_manual: bool = False) -> int:
    nutrition_snapshot = sha256_normalized(input_path)
    rows = json.loads(input_path.read_text(encoding="utf-8"))
    if not isinstance(rows, list):
        raise ValueError("Nutrition input JSON must contain a top-level array.")

    unique_paths = sorted({
        path
        for row in rows
        if isinstance(row, dict)
        for path in [safe_nin_image_path(row.get("image_url") or row.get("image"))]
        if path is not None
    })

    existing_crops: dict[str, dict[str, object]] = {}
    manual_preserved = 0
    if output_path.is_file() and not (force and overwrite_manual):
        try:
            prev = json.loads(output_path.read_text(encoding="utf-8"))
            if (
                isinstance(prev, dict)
                and prev.get("schemaVersion") == 1
                and isinstance(prev.get("crops"), dict)
            ):
                snapshot_matches = prev.get("nutritionSnapshot") == nutrition_snapshot
                for key, val in prev["crops"].items():
                    if key not in unique_paths or not isinstance(val, dict):
                        continue
                    is_manual = val.get("manual") is True
                    if is_manual:
                        existing_crops[key] = val
                        manual_preserved += 1
                    elif not force and snapshot_matches:
                        existing_crops[key] = val
        except (OSError, json.JSONDecodeError):
            pass

    pending = [p for p in unique_paths if p not in existing_crops]
    crops = dict(existing_crops)
    failed: list[tuple[str, str]] = []

    if pending:
        if shutil.which("ffmpeg") is None:
            print("ERROR: ffmpeg is required in PATH to decode WebP/PNG/JPEG images.", file=sys.stderr)
            return 2
        with ThreadPoolExecutor(max_workers=max(1, workers)) as executor:
            futures = [executor.submit(fetch_and_analyze_path, path) for path in pending]
            for future in as_completed(futures):
                img_path, crop, err = future.result()
                if crop is not None:
                    crops[img_path] = crop
                else:
                    failed.append((img_path, err or "failed"))

    ordered_crops = {key: crops[key] for key in sorted(crops)}
    document = {
        "schemaVersion": 1,
        "nutritionSnapshot": nutrition_snapshot,
        "crops": ordered_crops,
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    manual_note = f", {manual_preserved} manual preserved" if manual_preserved else ""
    print(
        f"Processed {len(unique_paths)} unique NIN images: "
        f"{len(ordered_crops)} cropped ({len(existing_crops)} cached{manual_note}, {len(ordered_crops) - len(existing_crops)} new), "
        f"{len(failed)} failed."
    )
    if failed:
        for img_path, err in sorted(failed)[:10]:
            print(f"  WARN failed {img_path}: {err}", file=sys.stderr)
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT, help="Path to vdd_mon_an.json")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="Path to write food_image_crops.json")
    parser.add_argument("--workers", type=int, default=12, help="Concurrent HTTP/ffmpeg workers")
    parser.add_argument("--force", action="store_true", help="Recompute auto entries even if cached (preserves manual:true unless --overwrite-manual)")
    parser.add_argument("--overwrite-manual", action="store_true", help="Recompute entries marked manual:true when used with --force")
    parser.add_argument("--single-image", type=Path, default=None, help="Analyze one local image file and print crop JSON")
    args = parser.parse_args(argv)

    if args.single_image is not None:
        if not args.single_image.is_file():
            parser.error(f"Image file not found: {args.single_image}")
        raw_head = args.single_image.read_bytes()[:4]
        if not raw_head.startswith(b"P6") and shutil.which("ffmpeg") is None:
            print("ERROR: ffmpeg is required to decode non-PPM images.", file=sys.stderr)
            return 2
        w, h, px = decode_image_file(args.single_image)
        print(json.dumps(detect_main_dish_crop(w, h, px), ensure_ascii=False))
        return 0

    if not args.input.is_file():
        parser.error(f"Nutrition input JSON not found: {args.input}")

    return run_batch(args.input, args.output, args.workers, args.force, overwrite_manual=args.overwrite_manual)


if __name__ == "__main__":
    raise SystemExit(main())
