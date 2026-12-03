#!/usr/bin/env python3
"""Verify the Android 15 Pixel 5 status bar used by the headless smoke test."""
import re
import struct
import sys


def check_geometry(dump):
    cutout = re.search(r"mDisplayCutout=DisplayCutout\{insets=Rect\(\d+,\s*(\d+)\s+-", dump)
    frame = re.search(r"(?m)^\s*InsetsSource id=\S+ type=statusBars frame=\[0,0\]\[\d+,(\d+)\] visible=true\b", dump)
    if not cutout or not frame:
        raise ValueError("Waiting for the display cutout and visible SystemUI status bar")
    cutout_top, bar_height = int(cutout[1]), int(frame[1])
    if cutout_top == 0 or bar_height < cutout_top:
        raise ValueError(f"SystemUI status bar is {bar_height}px with a {cutout_top}px cutout")
    return f"SystemUI status bar: {bar_height}px, cutout: {cutout_top}px"


def check_pixels(raw):
    # API 35 screencap writes width, height, format and color space before RGBA pixels.
    if len(raw) < 16:
        raise ValueError("Missing Android 15 screenshot header")
    width, height, pixel_format, _ = struct.unpack_from("<4I", raw)
    if (width, height) != (1080, 2340) or pixel_format not in (1, 2) or len(raw) != 16 + width * height * 4:
        raise ValueError("Expected a raw Android 15 Pixel 5 screenshot (1080x2340, RGBA/RGBX)")

    # The smoke app uses light system glyphs on its dark header. The Pixel 5
    # cutout places the clock at the left of the bar and the battery at the right.
    ranges = []
    for label, left, right in (("clock", 170, 305), ("icons", 900, 1020)):
        rows = []
        for y in range(38, 112):
            start = 16 + (width * y + left) * 4
            row = raw[start:start + (right - left) * 4]
            if sum(min(row[i:i + 3]) >= 220 for i in range(0, len(row), 4)) >= 3:
                rows.append(y)
        if not rows or rows[-1] < 78 or rows[-1] - rows[0] < 22:
            found = f"rows {rows[0]}-{rows[-1]}" if rows else "no light pixels"
            raise ValueError(f"Pixel 5 status bar {label} is clipped or missing ({found})")
        ranges.append(f"{label} rows {rows[0]}-{rows[-1]}")
    return "SystemUI glyphs: " + ", ".join(ranges)


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in ("geometry", "pixels"):
        sys.exit("Usage: check-android-15-status-bar.py {geometry|pixels} < ADB_OUTPUT")
    try:
        if sys.argv[1] == "geometry":
            print(check_geometry(sys.stdin.read()))
        else:
            print(check_pixels(sys.stdin.buffer.read()))
    except ValueError as error:
        sys.exit(str(error))


if __name__ == "__main__":
    main()
