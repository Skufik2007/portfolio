"""Hero sprite (front idle), 20x32 px. Renders PNG previews.

Usage: py hero.py
"""
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent

def body(cape_l, arm_l, torso, arm_r, cape_r):
    return "..o" + cape_l + "o" + arm_l + "o" + torso + "o" + arm_r + "o" + cape_r + "o.."


FRONT = [
    "........................",
    ".........oooooo.........",
    ".......oohhhhhhoo.......",
    "......ohjjhhhhhhHo......",
    ".....ohjjhhhhhhhHHo.....",
    ".....ohhhhhhhhhhHHo.....",
    ".....ohhHhhhHhhHHHo.....",
    ".....oHhssHssssHHHo.....",
    ".....oHsHHssssHHSHo.....",
    ".....oHssessssesSHo.....",
    ".....oSssessssesSSo.....",
    ".....oSssssKksskSSo.....",
    ".......oSsssssSSo.......",
    "....oollmoSSSSomMnoo....",
    "..oclllmmottttoMMnnoCo..",
    body("c", "mM", "mmtggTMn", "Mn", "C"),
    body("c", "mM", "mMgtTgMn", "Mn", "C"),
    body("c", "mM", "mmtggTMn", "Mn", "C"),
    body("c", "mM", "mMttTTMn", "Mn", "C"),
    body("c", "mM", "mmttTTMn", "Mn", "C"),
    body("c", "mM", "bbbggbBB", "nn", "C"),
    body("c", "ss", "MmttTTMn", "Sk", "C"),
    body("c", "sS", "nMttTTnn", "Sk", "C"),
    "....occonMttTTnnoCCo....",
    "....occcoTTTTTToCCCo....",
    "....occopppoopPPoCCo....",
    "....ocCopppoopPPoCco....",
    ".....ocoppPoopPPoCo.....",
    "......oofffoofFFoo......",
    "......offfFoofFFFo......",
    "......oooooooooooo......",
    ".......xxxxxxxxxx.......",
]

# Day 1: warm palette
PAL_DAY1 = {
    "o": (42, 29, 43),     # outline
    "j": (168, 108, 66),   # hair highlight
    "h": (122, 72, 48),    # hair
    "H": (82, 46, 36),     # hair shadow
    "s": (240, 190, 150),  # skin
    "S": (205, 140, 110),  # skin shadow
    "r": (226, 150, 130),  # blush
    "k": (150, 85, 75),
    "K": (170, 100, 88),   # mouth light    # skin dark / mouth
    "e": (40, 30, 45),     # eyes
    "l": (220, 226, 230),  # metal highlight
    "m": (160, 170, 180),  # metal
    "M": (110, 118, 135),  # metal shadow
    "n": (70, 74, 95),     # metal dark
    "t": (176, 52, 48),    # tabard
    "T": (118, 32, 40),    # tabard shadow
    "g": (238, 196, 92),   # gold
    "b": (120, 78, 50),    # belt
    "B": (82, 52, 38),     # belt shadow
    "c": (54, 92, 84),     # cape
    "C": (34, 60, 60),     # cape shadow
    "p": (86, 80, 110),    # pants
    "P": (58, 52, 80),     # pants shadow
    "f": (110, 70, 50),    # boots
    "F": (72, 44, 36),     # boots shadow
    "x": (0, 0, 0, 60),    # ground shadow
}


def plague(pal: dict, k: float = 0.65) -> dict:
    """Day 3: desaturate toward grey-green and darken."""
    out = {}
    for key, c in pal.items():
        if len(c) == 4:
            out[key] = c
            continue
        r, g, b = c
        grey = 0.3 * r + 0.59 * g + 0.11 * b
        tint = (grey * 0.92, grey * 1.0, grey * 0.88)
        out[key] = tuple(int((c[i] * (1 - k) + tint[i] * k) * 0.85) for i in range(3))
    return out


def render(grid, pal) -> Image.Image:
    h, w = len(grid), len(grid[0])
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    for y, row in enumerate(grid):
        assert len(row) == w, f"row {y} has {len(row)} px"
        for x, ch in enumerate(row):
            if ch != ".":
                c = pal[ch]
                img.putpixel((x, y), c if len(c) == 4 else (*c, 255))
    return img


def preview(sprites, scale=10, bg=(58, 46, 40)) -> Image.Image:
    pad = 4
    w = sum(s.width for s in sprites) + pad * (len(sprites) + 1)
    h = max(s.height for s in sprites) + pad * 2
    sheet = Image.new("RGBA", (w, h), (*bg, 255))
    x = pad
    for s in sprites:
        sheet.alpha_composite(s, (x, pad))
        x += s.width + pad
    return sheet.resize((w * scale, h * scale), Image.NEAREST)


if __name__ == "__main__":
    day1 = render(FRONT, PAL_DAY1)
    day3 = render(FRONT, plague(PAL_DAY1))
    day1.save(HERE / "hero_front.png")
    preview([day1, day3]).save(HERE / "hero_preview.png")
    print("ok")
