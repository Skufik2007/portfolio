"""Hero walk cycle: down / up / right / left, idle + 4 walk frames, 24x32 px.

Usage: py hero_walk.py
Outputs (next to this file):
  hero_sheet.png              rows: down, up, right, left; cols: idle, walk1..4
  gm/spr_hero_walk_<dir>_strip4.png   GameMaker strips (4 frames each)
  gm/spr_hero_idle_<dir>.png
  hero_walk_preview.gif       x8 preview, all directions walking
"""
from pathlib import Path
from PIL import Image

from hero import FRONT, PAL_DAY1, render, body

HERE = Path(__file__).parent
W, H = 24, 32


def put(row: str, col: int, s: str) -> str:
    return row[:col] + s + row[col + len(s):]


# ---------------------------------------------------------------- arms
# Arm columns in rows 15..22 (+ row 23 below the hand), front/back views.
ARM_L = {
    "mid": ["mM"] * 6 + ["ss", "sS"] + ["cc"],
    "fwd": ["mM"] * 7 + ["ss"] + ["sS"],
    "back": ["mM"] * 5 + ["ss", "sS", "cc"] + ["cc"],
}
ARM_R = {
    "mid": ["Mn"] * 5 + ["nn", "Sk", "Sk"] + ["CC"],
    "fwd": ["Mn"] * 5 + ["nn", "Mn", "Sk"] + ["Sk"],
    "back": ["Mn"] * 5 + ["Sk", "Sk", "CC"] + ["CC"],
}


def with_arms(upper: list[str], left: str, right: str) -> list[str]:
    rows = list(upper)
    for i in range(9):
        r = 15 + i
        rows[r] = put(rows[r], 5, ARM_L[left][i])
        rows[r] = put(rows[r], 17, ARM_R[right][i])
    return rows


# ---------------------------------------------------------------- front (down)
FRONT_UP = FRONT[:25]
FRONT_LOW = {
    "idle": FRONT[25:],
    "a": [
        "....occopppoopPPoCCo....",
        "....ocCopppoopPPoCco....",
        ".....ocoppPoofFFoCo.....",
        "......oopppoofFFFo......",
        ".......offfooooooo......",
        "......offfFo............",
        "......ooooooxxxxx.......",
    ],
    "b": [
        "....occopppoopPPoCCo....",
        "....ocCopppoopPPoCco....",
        ".....ocofffoopPPoCo.....",
        "......offfFoopPPoo......",
        "......ooooooofFFo.......",
        "............ofFFFo......",
        ".......xxxxxoooooo......",
    ],
}

# ---------------------------------------------------------------- back (up)
BACK_UP = [
    "........................",
    ".........oooooo.........",
    ".......oohhhhhhoo.......",
    "......ohjjhhhhhhHo......",
    ".....ohjjhhhhhhhHHo.....",
    ".....ohhjhhhhhhhHHo.....",
    ".....ohhhhhhhhhhHHo.....",
    ".....ohhhhhhhhhHHHo.....",
    ".....oHhhhhhhhhHHHo.....",
    ".....oHhhHhhhHhhHHo.....",
    ".....oHHhHHhHHhHHHo.....",
    ".....oHHHSsssSHHHHo.....",
    ".......oSsssssSSo.......",
    "....oocccccccccCCCoo....",
    "...occcCcccccCcccCCCo...",
    "...occcCcccccCcccCCCo...",
    "...occcCcccccCcccCCCo...",
    "...occcCcccccCcccCCCo...",
    "...occcCcccccCcccCCCo...",
    "..occccCcccccCcccCCCCo..",
    "..occccCcccccCcccCCCCo..",
    "..occccCcccccCcccCCCCo..",
    "..occccCcccccCcccCCCCo..",
    "..occccCcccccCcccCCCCo..",
    "..occccCcccccCcccCCCCo..",
]
BACK_LOW = {
    "idle": [
        "...occcCcccccCcccCCCo...",
        "...oooooooooooooooooo...",
        ".......opppoopPPo.......",
        "......oofffoofFFoo......",
        "......offfFoofFFFo......",
        "......oooooooooooo......",
        ".......xxxxxxxxxx.......",
    ],
    "a": [
        "...occcCcccccCcccCCCo...",
        "...oooooooooooooooooo...",
        ".......opppoofFFo.......",
        "......oopppoofFFFo......",
        ".......offfooooooo......",
        "......offfFo............",
        "......ooooooxxxxx.......",
    ],
    "b": [
        "...occcCcccccCcccCCCo...",
        "...oooooooooooooooooo...",
        ".......offfoopPPo.......",
        "......offfFoopPPoo......",
        "......ooooooofFFo.......",
        "............ofFFFo......",
        ".......xxxxxoooooo......",
    ],
}

# ---------------------------------------------------------------- side (left)
# Drawn facing LEFT (idle redrawn by the author); "right" is the mirror.
SIDE_UP = [
    "........................",
    ".........oooooo.........",
    ".......oohhhhhhoo.......",
    "......ohhhhhhhjjho......",
    ".....oHhhhhhhhhjjho.....",
    ".....oHhhhhhhhhhhho.....",
    ".....osssshHhhhhhHo.....",
    ".....osssssHhhhhhHo.....",
    ".....ossHHssHhhhhHo.....",
    ".....ossesssHhhhhHo.....",
    "....osssessskHhhHHo.....",
    ".....osKsssssSHHHHo.....",
    ".....ossssssssSSoo......",
    "......ooooSSSSocco......",
    ".......ottMmmloccco.....",
    ".......oTtmllmoccco.....",
    ".......otoMmomoccco.....",
    ".......otoMmomoccco.....",
    ".......oToMmomoccco.....",
    ".......obonmoboccco.....",
    ".......otoSsomoccco.....",
    ".......oToSsonocco......",
    ".......oTToonMocco......",
    ".......oTTTTooocco......",
    ".......ooTTTTooco.......",
]
SIDE_ARM = {  # rows 16..22, cols 8..13; fwd = hand toward facing side
    "mid": None,
    "fwd": ["toMmom", "toMmom", "oMmomm", "oSsobb", "oSkoMm", "TooMMn", "TTTMnM"],
    "back": ["toMmom", "toMmom", "TtoMmo", "bbonmo", "ttoSso", "TToSko", "TTTooM"],
}
SIDE_LOW = {
    "idle": [
        "........oPpppoo.........",
        "........oPpppo..........",
        "........oPPppo..........",
        "........oFfffo..........",
        ".......oFFfffo..........",
        ".......ooooooo..........",
        "........xxxxxxx.........",
    ],
    "a": [  # near leg forward, far leg back
        "........oPpppoo.........",
        "........opppPPo.........",
        ".......opppoPPo.........",
        "......opppo.oPPo........",
        ".....offfFo..oFFo.......",
        ".....ooooooo.oooo.......",
        "......xxxxxxxxxx........",
    ],
    "b": [  # far leg forward, near leg back
        "........oPPpppo.........",
        ".......oPPoppPo.........",
        "......oPPo.oppPo........",
        ".....oFFFo..offfo.......",
        ".....oFFFo..offfo.......",
        ".....ooooo..ooooo.......",
        "......xxxxxxxxxx........",
    ],
}


def side_arms(upper: list[str], state: str) -> list[str]:
    rows = list(upper)
    if SIDE_ARM[state]:
        for i, seg in enumerate(SIDE_ARM[state]):
            rows[16 + i] = put(rows[16 + i], 8, seg)
    return rows


# ---------------------------------------------------------------- frames
def compose(upper: list[str], lower: list[str], lift: int = 0) -> list[str]:
    """upper = rows 0..24, lower = rows 25..31. lift=1 raises the body 1 px
    and repeats the first lower row to fill the gap."""
    if lift:
        grid = upper[lift:] + [lower[0]] * lift + lower
    else:
        grid = upper + lower
    assert len(grid) == H, len(grid)
    return grid


def sway(grid: list[str], dx: int, rows=range(23, 27)) -> list[str]:
    """Shift the cape hem rows 1 px sideways."""
    g = list(grid)
    for r in rows:
        g[r] = ("." + g[r][:-1]) if dx > 0 else (g[r][1:] + ".")
    return g


def frames(direction: str) -> list[list[str]]:
    """idle, then walk: contact A, passing, contact B, passing."""
    if direction in ("down", "up"):
        if direction == "down":
            low = FRONT_LOW
            mid = with_arms(FRONT_UP, "mid", "mid")
            a = with_arms(FRONT_UP, "back", "fwd")
            b = with_arms(FRONT_UP, "fwd", "back")
        else:  # arms are hidden under the cape; the cape hem sways instead
            low = BACK_LOW
            mid = a = b = BACK_UP
        out = [
            compose(mid, low["idle"]),
            compose(a, low["a"]),
            compose(mid, low["idle"], lift=1),
            compose(b, low["b"]),
            compose(mid, low["idle"], lift=1),
        ]
        if direction == "up":
            out[1] = sway(out[1], 1)
            out[3] = sway(out[3], -1)
        return out
    # side: near leg forward in A, so near arm swings back
    return [
        compose(SIDE_UP, SIDE_LOW["idle"]),
        compose(side_arms(SIDE_UP, "back"), SIDE_LOW["a"]),
        compose(SIDE_UP, SIDE_LOW["idle"], lift=1),
        compose(side_arms(SIDE_UP, "fwd"), SIDE_LOW["b"]),
        compose(SIDE_UP, SIDE_LOW["idle"], lift=1),
    ]


def build(pal=PAL_DAY1) -> dict[str, list[Image.Image]]:
    out = {}
    for d in ("down", "up", "left"):
        out[d] = [render(g, pal) for g in frames(d)]
    out["right"] = [im.transpose(Image.FLIP_LEFT_RIGHT) for im in out["left"]]
    return out


if __name__ == "__main__":
    sprites = build()
    dirs = ["down", "up", "right", "left"]

    sheet = Image.new("RGBA", (W * 5, H * 4), (0, 0, 0, 0))
    for r, d in enumerate(dirs):
        for c, im in enumerate(sprites[d]):
            sheet.alpha_composite(im, (c * W, r * H))
    sheet.save(HERE / "hero_sheet.png")

    gm = HERE / "gm"
    gm.mkdir(exist_ok=True)
    for d in dirs:
        strip = Image.new("RGBA", (W * 4, H), (0, 0, 0, 0))
        for i, im in enumerate(sprites[d][1:]):
            strip.alpha_composite(im, (i * W, 0))
        strip.save(gm / f"spr_hero_walk_{d}_strip4.png")
        sprites[d][0].save(gm / f"spr_hero_idle_{d}.png")

    # Static preview of the sheet, x8 on a ground colour
    bg = (74, 92, 58, 255)
    pv = Image.new("RGBA", sheet.size, bg)
    pv.alpha_composite(sheet)
    pv.resize((pv.width * 8, pv.height * 8), Image.NEAREST).save(HERE / "hero_sheet_preview.png")

    # Animated GIF: 4 directions side by side, walking
    S = 8
    gif = []
    for f in range(4):
        fr = Image.new("RGBA", (W * 4 + 12, H + 4), bg)
        for i, d in enumerate(dirs):
            fr.alpha_composite(sprites[d][1 + f], (2 + i * (W + 3), 2))
        gif.append(fr.resize((fr.width * S, fr.height * S), Image.NEAREST).convert("RGB"))
    gif[0].save(HERE / "hero_walk_preview.gif", save_all=True, append_images=gif[1:],
                duration=150, loop=0)
    print("ok")
