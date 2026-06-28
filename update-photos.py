#!/usr/bin/env python3
"""
Bubloo Clock — photos.json regenerator

Run this whenever you add or remove photos in the pics/ directory.
It rewrites photos.json with the current list, which the slideshow reads.

Usage:  python update-photos.py
"""

import json
import os
import sys
import urllib.parse

APP_DIR = os.path.dirname(os.path.abspath(__file__))
PICS_DIR = os.path.join(APP_DIR, "pics")
OUTPUT = os.path.join(APP_DIR, "photos.json")
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp"}


def main():
    if not os.path.isdir(PICS_DIR):
        print(f"error: {PICS_DIR} not found", file=sys.stderr)
        sys.exit(1)

    files = sorted(
        f for f in os.listdir(PICS_DIR)
        if os.path.splitext(f)[1].lower() in IMAGE_EXTENSIONS
    )
    photos = ["pics/" + urllib.parse.quote(f) for f in files]

    with open(OUTPUT, "w", encoding="utf-8") as out:
        json.dump({"photos": photos}, out, indent=2)
        out.write("\n")

    print(f"wrote {len(photos)} photos to {os.path.relpath(OUTPUT, APP_DIR)}")


if __name__ == "__main__":
    main()
