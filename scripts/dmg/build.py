import re
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from dmgbuild import build_dmg
from ds_store import DSStore


BACKGROUND_WIDTH = 640
BACKGROUND_HEIGHT = 385
TITLE_BAR_HEIGHT = 32
WINDOW_SIZE = (BACKGROUND_WIDTH, BACKGROUND_HEIGHT + TITLE_BAR_HEIGHT)
ICON_SIZE = 128
ICONS = {"Kavo.app": (130, 182), "应用程序": (510, 182)}


def verify(output, mount):
    mount.mkdir()
    subprocess.run(
        ["diskutil", "image", "attach", "--readOnly", "--nobrowse", "--mountPoint", mount, output],
        check=True, stdout=subprocess.DEVNULL,
    )
    try:
        if (mount / "应用程序").readlink() != Path("/Applications"):
            raise ValueError("Invalid Applications shortcut")
        with DSStore.open(str(mount / ".DS_Store"), "r") as layout:
            window = layout["."]["bwsp"]
            view = layout["."]["icvp"]
            bounds = tuple(map(int, re.findall(r"\d+", window["WindowBounds"])))
            if bounds[-2:] != WINDOW_SIZE or window["ShowToolbar"] or view["iconSize"] != ICON_SIZE:
                raise ValueError("Incorrect Finder window or icon size")
            if not (mount / ".background.tiff").is_file() or view["backgroundType"] != 2:
                raise ValueError("Missing Finder background")
            for name, position in ICONS.items():
                if layout[name]["Iloc"] != position:
                    raise ValueError(f"Incorrect Finder position for {name}")
        subprocess.run(["codesign", "--verify", "--deep", "--strict", mount / "Kavo.app"], check=True)
    finally:
        subprocess.run(["diskutil", "eject", mount], check=True)


def build(app, output):
    artwork = Path(__file__).with_name("background.svg")
    with TemporaryDirectory() as directory:
        background = Path(directory) / "background.png"
        retina = Path(directory) / "background@2x.png"
        for path, width in [(background, BACKGROUND_WIDTH), (retina, BACKGROUND_WIDTH * 2)]:
            subprocess.run(
                ["sips", "-s", "format", "png", "--resampleWidth", str(width), artwork, "--out", path],
                check=True, stdout=subprocess.DEVNULL,
            )
        build_dmg(str(output), "Kavo", settings={
            "files": [str(app)],
            "symlinks": {"应用程序": "/Applications"},
            "icon": str(app / "Contents/Resources/AppIcon.icns"),
            "background": str(background),
            "window_rect": ((260, 180), WINDOW_SIZE),
            "show_toolbar": False,
            "icon_locations": ICONS,
            "icon_size": ICON_SIZE,
            "text_size": 14,
        })
        verify(output, Path(directory) / "mounted")


if __name__ == "__main__":
    build(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
