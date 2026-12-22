"""Makes the two font files in src/assets/fonts/ again from the official JetBrains Mono release.

Needs fonttools and brotli (pip install fonttools brotli), and the release's TTF files:
https://github.com/JetBrains/JetBrainsMono/tree/v2.304/fonts/ttf

Usage: python3 scripts/subset-fonts.py <folder with JetBrainsMono-Regular.ttf and -Bold.ttf>
"""

import hashlib
import sys
from pathlib import Path

from fontTools import subset

# Version 2.304. Another file gives other output, so it is refused.
SOURCES = {
    "Regular": "a0bf60ef0f83c5ed4d7a75d45838548b1f6873372dfac88f71804491898d138f",
    "Bold": "5590990c82e097397517f275f430af4546e1c45cff408bde4255dad142479dcb",
}

# English and Spanish text (ASCII and Latin-1) and the signs the page writes. Keep it the same as
# unicode-range in src/index.css; scripts/fonts.test.ts compares the two.
UNICODES = "U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-2019,U+201C-201D,U+2026,U+2190-2194,U+2212,U+25B2,U+25BC,U+25CB,U+25CF"

OUT = Path(__file__).resolve().parent.parent / "src" / "assets" / "fonts"


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    OUT.mkdir(parents=True, exist_ok=True)
    for style, digest in SOURCES.items():
        source = Path(sys.argv[1]) / f"JetBrainsMono-{style}.ttf"
        if hashlib.sha256(source.read_bytes()).hexdigest() != digest:
            sys.exit(f"{source} is not JetBrains Mono 2.304")
        target = OUT / f"jetbrains-mono-{style.lower()}.woff2"
        subset.main([
            str(source),
            f"--unicodes={UNICODES}",
            "--flavor=woff2",
            f"--output-file={target}",
            "--layout-features=",  # no code ligatures: the page shows names exactly as they are
            "--no-hinting",
            "--name-IDs=0,1,2,3,4,5,6,13,14",  # keeps the copyright and the licence in the file
            "--no-recalc-timestamp",
        ])
        print(f"{target.name}: {target.stat().st_size} bytes")


if __name__ == "__main__":
    main()
