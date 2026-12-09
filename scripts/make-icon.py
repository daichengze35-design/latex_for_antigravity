#!/usr/bin/env python3
"""
Builds the app icon from the Antigravity artwork on this machine.

The mark is Antigravity's own: the desktop app ships a 512x512 `icon.png` inside
`resources/app.asar`, and this front-end is a front-end for the same CLI, so it
carries the same mark on the taskbar. The artwork is read from the installed
app rather than committed here — it is Google's, and a public repository has no
business redistributing it. If Antigravity is not installed, the script says so
and leaves any existing icons alone; electron-builder then falls back to its
default icon, which only affects packaging, not the app.

Outputs, into build/:
  icon.png   1024x1024 RGBA, transparent outside the tile.
  icon.ico   Every size Explorer and the taskbar ask for.

Run:  python scripts/make-icon.py
"""
import json
import os
import struct
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "build"

CANVAS = 1024
ICO_SIZES = [256, 128, 64, 48, 32, 24, 16]

# Where the Antigravity desktop app installs itself.
CANDIDATES = [
    Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "antigravity" / "resources" / "app.asar",
    Path("/Applications/Antigravity.app/Contents/Resources/app.asar"),
]


def read_asar_entry(asar: Path, name: str) -> bytes:
    """
    One file out of an asar archive.

    The format is a small header, then the concatenated file data: a uint32
    that is always 4, a uint32 header length, the JSON header, then the payload.
    Entries are addressed by an offset relative to the payload start.
    """
    data = asar.read_bytes()
    # Archive header: [4][header size][payload size][JSON length][JSON…], where
    # the payload size is the JSON length plus padding to 4 bytes. The JSON
    # itself starts after the fourth word.
    _, header_size = struct.unpack_from("<II", data, 0)
    _, json_len = struct.unpack_from("<II", data, 8)
    header = json.loads(data[16 : 16 + json_len].decode("utf-8"))
    base = 8 + header_size

    node = header
    for part in name.split("/"):
        node = node["files"][part]
    if node.get("unpacked"):
        raise SystemExit(f"{name} is stored unpacked next to the archive")
    start = base + int(node["offset"])
    return data[start : start + int(node["size"])]


def load_mark() -> Image.Image:
    override = OUT / "antigravity-mark.png"
    if override.exists():
        return Image.open(override).convert("RGBA")
    for asar in CANDIDATES:
        if asar.exists():
            import io

            return Image.open(io.BytesIO(read_asar_entry(asar, "icon.png"))).convert("RGBA")
    raise SystemExit(
        "Antigravity is not installed (looked in %s); drop its icon.png at build/antigravity-mark.png "
        "or skip icon generation." % ", ".join(str(c) for c in CANDIDATES)
    )


def main() -> None:
    source = load_mark()
    if source.size != (512, 512):
        raise SystemExit(f"unexpected source size {source.size}; expected 512x512")
    for corner in ((0, 0), (511, 0), (0, 511), (511, 511)):
        if source.getpixel(corner)[3] != 0:
            raise SystemExit(f"source corner {corner} is not transparent")

    OUT.mkdir(parents=True, exist_ok=True)
    icon = source.resize((CANVAS, CANVAS), Image.LANCZOS)
    icon.save(OUT / "icon.png")
    icon.resize((256, 256), Image.LANCZOS).save(OUT / "icon.ico", sizes=[(s, s) for s in ICO_SIZES])

    print(f"wrote    : {OUT / 'icon.png'} ({CANVAS}x{CANVAS})")
    print(f"wrote    : {OUT / 'icon.ico'} ({', '.join(str(s) for s in ICO_SIZES)})")


if __name__ == "__main__":
    main()
