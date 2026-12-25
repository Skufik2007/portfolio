"""Hero: sword drawing animation, 4 directions x 24 frames, 64x64, 1.2 s.

Every direction has the same timing, so the game code does not depend on it:
0 idle, 1-3 the hand reaches the hilt, 4-5 grip, 6-14 the blade leaves the scabbard,
15-21 swing with a trail, 22 the trail fades, 23 combat stance.
Frame 0 equals spr_hero_idle_*, frame 23 is exported as spr_hero_ready_*.
To put the sword away play it backwards, exported with TRAIL = False:
the trail follows the blade only in the forward direction.

south  PixelLab key frames, frames between them and the swing are built here
north  PixelLab body (head turn, cape), weapon and right arm are drawn here
east, west  built here from the idle and combat stance sprites

Speed: frames 0-5 at 24 fps, 6-14 at 20 fps, 15-23 at 18 fps. In GameMaker set the sprite
speed to 20 fps and change image_speed in Step while the animation plays:
    if (image_index < 6) image_speed = 1.2;
    else if (image_index < 15) image_speed = 1;
    else image_speed = 0.9;

Only the trail is semi-transparent.
Origin for all sprites: x=32, y=53. Run: py hero_draw_sword.py
"""
import math
from pathlib import Path
from typing import NamedTuple

from PIL import Image

ART = Path(__file__).resolve().parent
SRC = ART / "pixellab" / "draw_src"
GM = ART / "pixellab" / "gm"
PREVIEW = ART / "pixellab" / "hero_draw_preview.gif"

SIZE = 64
FRAMES = 24
PHASE_FPS = {0: 24, 6: 20, 15: 18}     # first frame of the phase -> frames per second
HOLD_MS = 700
BLADE = 21
TRAIL = True

OUTLINE = "000000"
WEAPON_EDGE = "160a16"
STEEL_RIM, STEEL_LIGHT, STEEL_MID, STEEL_DARK = "5f6b84", "fafcfd", "aab7c6", "363351"
GOLD_LIGHT, GOLD, GOLD_DARK, BRONZE = "f3b34a", "e49742", "b1612b", "9b4e24"
LEATHER_LIGHT, LEATHER_DARK = "8b4320", "5a1a17"
CAPE_DARK, CAPE_LIGHT = "1a3a4a", "27666d"
RED, RED_DARK, BELT, BELT_DARK, MAIL = "c22826", "86112d", "722c19", "5d1c17", "2f1e37"
TRIM, TRIM_DARK = "cd803d", "b45f25"

Vec = tuple[float, float]
Piece = dict[tuple[int, int], str]


# --- pixels -----------------------------------------------------------------

def rgba(color: str) -> tuple[int, int, int, int]:
    return (*bytes.fromhex(color), 255)


def put(im: Image.Image, x: int, y: int, color: str) -> None:
    im.putpixel((x, y), rgba(color))


def clear(im: Image.Image, x: int, y: int) -> None:
    im.putpixel((x, y), (0, 0, 0, 0))


def put_all(im: Image.Image, points: list[tuple[int, int]], color: str = OUTLINE) -> None:
    for x, y in points:
        put(im, x, y, color)


def restore(im: Image.Image, src: Image.Image, points: list[tuple[int, int]]) -> None:
    for p in points:
        im.putpixel(p, src.getpixel(p))


def copy_box(dst: Image.Image, src: Image.Image, xs: range, ys: range) -> None:
    box = (xs.start, ys.start, xs.stop, ys.stop)
    dst.paste(src.crop(box), box[:2])


def moved(im: Image.Image, dx: int, dy: int) -> Image.Image:
    """Shifted copy, always 64x64: some generated frames are larger."""
    out = Image.new("RGBA", (SIZE, SIZE))
    out.paste(im, (dx, dy))
    return out


def around(x: int, y: int) -> list[tuple[int, int]]:
    near = [(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)]
    return [(i, j) for i, j in near if 0 <= i < SIZE and 0 <= j < SIZE]


def drop_grey_noise(im: Image.Image, low: int = 60) -> Image.Image:
    """Stray neutral grey pixels on the silhouette become outline."""
    src = im.copy()
    for y in range(SIZE):
        for x in range(SIZE):
            r, g, b, a = src.getpixel((x, y))
            neutral = a and low < r < 130 and max(r, g, b) - min(r, g, b) < 12
            if neutral and any(src.getpixel(p)[3] == 0 for p in around(x, y)):
                put(im, x, y, OUTLINE)
    return im


def idle(side: str) -> Image.Image:
    return Image.open(GM / f"spr_hero_idle_{side}.png").convert("RGBA")


def source(name: str) -> Image.Image:
    return Image.open(SRC / f"{name}.png").convert("RGBA")


def ready(side: str) -> Image.Image:
    name = {"s": "south", "e": "east", "n": "north", "w": "west"}[side]
    stance = source(f"ready_{name}")
    return moved(drop_grey_noise(stance) if side == "s" else stance, 0, -1)


# --- shapes at any angle ----------------------------------------------------

def unit(angle: float) -> Vec:
    """0 right, 90 up, 180 left."""
    a = math.radians(angle)
    return math.cos(a), -math.sin(a)


def along(p: Vec, u: Vec, t: float) -> Vec:
    return p[0] + u[0] * t, p[1] + u[1] * t


def field(origin: Vec, u: Vec, reach: float):
    """Pixels near origin: x, y, distance along u, distance across (> 0 is the upper, lit side)."""
    n = (-u[1], u[0])
    if n[1] > 0 or (n[1] == 0 and n[0] > 0):
        n = (-n[0], -n[1])
    ox, oy = origin
    for y in range(max(0, int(oy - reach)), min(SIZE, int(oy + reach) + 2)):
        for x in range(max(0, int(ox - reach)), min(SIZE, int(ox + reach) + 2)):
            dx, dy = x - ox, y - oy
            yield x, y, dx * u[0] + dy * u[1], dx * n[0] + dy * n[1]


def blade(guard: Vec, angle: float, visible: float | None = None) -> Piece:
    """Whole blade with a tip, or only the first `visible` px of it."""
    out: Piece = {}
    end = BLADE if visible is None else visible
    for x, y, t, s in field(guard, unit(angle), BLADE + 3):
        if not 0 < t <= end or abs(s) > 1.9:
            continue
        tip = visible is None and t > BLADE - 2.2
        if tip and abs(s) > 1.2:
            continue
        if (tip and t > BLADE - 1.1) or s > 1.0:
            out[x, y] = STEEL_RIM
        else:
            out[x, y] = STEEL_LIGHT if s > 0 else (STEEL_MID if s > -1.0 else STEEL_DARK)
    return out


def hilt(guard: Vec, angle: float, half: float = 2.7) -> Piece:
    """Guard, grip and pommel."""
    out: Piece = {}
    for x, y, t, s in field(guard, unit(angle), 8):
        if abs(t) <= 0.6 and abs(s) <= half:
            out[x, y] = GOLD_LIGHT if abs(s) < 1.1 else (GOLD if abs(s) < 2.2 else BRONZE)
        elif -4.2 < t < -0.6 and abs(s) <= 0.6:
            out[x, y] = BELT
        elif -5.6 <= t <= -4.2 and abs(s) <= 0.75:
            out[x, y] = GOLD_LIGHT
    return out


def sheath(mouth: Vec, angle: float, start: float, end: float) -> Piece:
    out: Piece = {}
    for x, y, t, s in field(mouth, unit(angle), end + 3):
        if not start <= t <= end or abs(s) > 1.15:
            continue
        if t > end - 2.3:
            out[x, y] = GOLD_LIGHT if s > 0 else GOLD_DARK
        else:
            out[x, y] = LEATHER_LIGHT if s > 0 else LEATHER_DARK
    return out


GLOVE_LEN, BRACER_LEN, TRIM_LEN = 3.2, 4.0, 1.6
UPPER_ARM, FOREARM = 6.0, GLOVE_LEN + BRACER_LEN + TRIM_LEN


def limb(hand: Vec, root: Vec, glove: float = GLOVE_LEN, bracer: float = BRACER_LEN,
         trim: float = TRIM_LEN, half: float = 1.7) -> Piece:
    """Straight arm from the hand to root: glove, steel bracer, red trim, mail sleeve."""
    dx, dy = root[0] - hand[0], root[1] - hand[1]
    length = math.hypot(dx, dy) or 1.0
    start = -glove / 2
    out: Piece = {}
    for x, y, t, s in field(hand, (dx / length, dy / length), length + 4):
        d = t - start
        if d < 0 or t > length or abs(s) > half or (d < 0.7 and abs(s) > half - 0.5):
            continue
        if d < glove:
            tones = ("974b24", "8b4320", "672317")
        elif d < glove + bracer:
            tones = ("e7f3f8", "aab7c6", "585b72")
        elif d < glove + bracer + trim:
            tones = ("ca382a", "c22826", "86112d")
        else:
            tones = ("645267", "4a3a52", "2f1e37")
        level = s / half
        out[x, y] = tones[0 if level > 0.33 else (1 if level > -0.33 else 2)]
    return out


def fist(hand: Vec, back: int) -> Piece:
    """Glove around the grip. back: direction to the wrist, +1 right, -1 left."""
    return limb(hand, (hand[0] + back, hand[1]), bracer=0, trim=0)


def bent_arm(hand: Vec, shoulder: Vec) -> Piece:
    """Arm with the elbow hanging below the shoulder-hand line."""
    dx, dy = hand[0] - shoulder[0], hand[1] - shoulder[1]
    d = math.hypot(dx, dy)
    if d >= UPPER_ARM + FOREARM - 0.3:
        return limb(hand, shoulder)
    a = (UPPER_ARM ** 2 - FOREARM ** 2 + d ** 2) / (2 * d)
    h = math.sqrt(max(0.0, UPPER_ARM ** 2 - a ** 2))
    ux, uy = dx / d, dy / d
    n = (-uy, ux) if ux > 0 else (uy, -ux)
    elbow = along(along(shoulder, (ux, uy), a), n, h)
    return {**limb(elbow, shoulder, glove=0, bracer=0, trim=0), **limb(hand, elbow)}


# --- layers -----------------------------------------------------------------

def outline(piece: Piece, color: str = OUTLINE) -> Piece:
    return {q: color for x, y in piece for q in around(x, y) if q not in piece}


def lay(im: Image.Image, piece: Piece, behind: Image.Image | None = None) -> None:
    """Draw a piece; with `behind` only where that body is transparent."""
    for p, color in piece.items():
        if behind is None or behind.getpixel(p)[3] == 0:
            im.putpixel(p, rgba(color))


def lay_outlined(im: Image.Image, piece: Piece, behind: Image.Image | None = None) -> None:
    lay(im, outline(piece), behind)
    lay(im, piece, behind)


def lay_grip(im: Image.Image, weapon: Piece, glove: Piece, arm: Piece, body: Image.Image,
             behind: Image.Image | None = None) -> None:
    """Hilt and the glove holding it.

    The dark edge of the hilt goes only on the background and the edge of the glove
    never cuts the guard, so the guard stays one readable line across the hand.
    """
    edge = {q: c for q, c in outline(weapon, WEAPON_EDGE).items() if q not in arm}
    lay(im, edge, behind=body)
    lay(im, {q: c for q, c in weapon.items() if not (c == BRONZE and q in arm)})
    metal = {q for q, c in weapon.items() if c in (GOLD_LIGHT, GOLD)}
    lay(im, {q: c for q, c in outline(glove).items() if q not in metal}, behind)
    lay(im, glove, behind)


def crouch(im: Image.Image, cut: int = 45) -> Image.Image:
    """Rows above `cut` go 1 px down, feet stay."""
    out = im.copy()
    out.paste((0, 0, 0, 0), (0, 0, SIZE, cut + 1))
    out.paste(im.crop((0, 0, SIZE, cut)), (0, 1))
    return out


# strength -> [(first row, shift in px)]
SWAY = {0: [], 1: [(41, 1)], 2: [(38, 1), (41, 2)], 3: [(36, 1), (38, 2), (41, 3)]}


def sway_cape(im: Image.Image, strength: int, inner: int, step: int) -> Image.Image:
    """Push the lower cape away. inner: its first column, step: +1 to the right, -1 to the left."""
    src = im.copy()
    for y in range(34, 49):
        k = max([shift for row, shift in SWAY[strength] if y >= row], default=0)
        for i in range(12 if k else 0):
            x = inner + step * i
            im.putpixel((x, y), src.getpixel((x - step * k if i >= k else inner - step, y)))
    return im


# --- trail of the blade --------------------------------------------------------

# frame -> (guard, blade angle); the way between two frames is a straight interpolation
Swing = dict[int, tuple[Vec, float]]

TRAIL_LIFE = 2.8        # frames


class TrailStyle(NamedTuple):
    inner: float        # inner radius of the crescent next to the blade, share of its length
    narrowing: float    # how much the inner radius grows towards the old end
    fade: float         # how much fainter the inner side is
    oldest: float       # share of TRAIL_LIFE
    shades: list[tuple[float, str, int]]    # brightness limit, colour, alpha


TRAIL_AIR = TrailStyle(0.58, 0.40, 1.25, 1.0, [
    (0.22, "f2f8fb", 235), (0.42, "cfdfe9", 190), (0.64, "aebfd0", 130), (9.0, "93a7bd", 75)])
# Over the figure the trail is a thin opaque line: a transparent one looks like dirt on the armour.
TRAIL_BODY = TrailStyle(0.86, 0.12, 0.9, 0.75, [(0.26, "f2f8fb", 255), (0.46, "cfdfe9", 255), (9.0, "aab7c6", 255)])


def pose_at(path: Swing, t: float) -> tuple[Vec, float]:
    a = max(k for k in path if k <= t)
    b = min(k for k in path if k >= t)
    if a == b:
        return path[a]
    f = (t - a) / (b - a)
    (g0, a0), (g1, a1) = path[a], path[b]
    return (g0[0] + (g1[0] - g0[0]) * f, g0[1] + (g1[1] - g0[1]) * f), a0 + (a1 - a0) * f


def trail(path: Swing, k: int, style: TrailStyle) -> dict[tuple[int, int], tuple[int, int, int, int]]:
    """Area the blade has swept before frame k: a crescent, thin and faint at the old end."""
    first, last = min(path), max(path)
    if k > last:
        last -= 0.6         # the blade went a bit too far and came back: no ghost of that
    freshest: dict[tuple[int, int], tuple[float, float]] = {}
    step = 0.02
    for i in range(int(TRAIL_LIFE / step), -1, -1):
        t = k - i * step
        if not first <= t <= last:
            continue
        guard, angle = pose_at(path, t)
        u = unit(angle)
        r = 5.0
        while r <= BLADE - 0.3:
            x, y = along(guard, u, r)
            p = (int(x + 0.5), int(y + 0.5))
            if 0 <= p[0] < SIZE and 0 <= p[1] < SIZE:
                freshest[p] = (i * step / TRAIL_LIFE, r / BLADE)
            r += 0.45
    out = {}
    for p, (age, radius) in freshest.items():
        if age > style.oldest or radius < style.inner + style.narrowing * age ** 0.8:
            continue
        value = age + style.fade * (1 - radius)
        color, alpha = next((c, a) for limit, c, a in style.shades if value < limit)
        out[p] = (*bytes.fromhex(color), alpha)
    return out


def add_trail(im: Image.Image, path: Swing, k: int, front: set[tuple[int, int]] | None = None) -> Image.Image:
    """Trail under the whole figure, or in front of it except the pixels in `front`."""
    if not TRAIL or not min(path) < k < FRAMES - 1:
        return im
    out = Image.new("RGBA", im.size)
    for p, color in trail(path, k, TRAIL_AIR).items():
        out.putpixel(p, color)
    out.alpha_composite(im)
    if front is not None:
        for p, color in trail(path, k, TRAIL_BODY).items():
            if im.getpixel(p)[3] and p not in front:
                out.putpixel(p, color)
    return out


# --- west: the scabbard is on the near side ---------------------------------

WEST_CAPE = (36, 1)         # first column, direction of the sway
WEST_LEFT_ARM = [(x, y) for y in range(33, 39) for x in range(29, 34)] + [
    (25, 38), (26, 38), (27, 38), (28, 38), (27, 37), (28, 37), (24, 38),
    (25, 39), (26, 39), (27, 39), (28, 39), (29, 39), (25, 40), (26, 40), (27, 40), (28, 40)]

# steel: px of the blade out of the scabbard, back: how far the left hand pulls the scabbard
WEST_PULL = [
    dict(steel=0, angle=-48, scabbard=-62, sway=0, shoulder=(29.0, 35.0)),
    dict(steel=0, angle=-45, scabbard=-57, sway=1, shoulder=(29.0, 35.0), down=True),
    dict(steel=0, angle=-43, scabbard=-51, sway=1, shoulder=(29.0, 36.0), down=True, look=True),
    dict(steel=1.6, angle=-42, scabbard=-46, sway=2, shoulder=(29.0, 36.0), down=True, look=True),
    dict(steel=2.8, angle=-41, scabbard=-42, sway=2, shoulder=(29.0, 36.0), down=True, look=True),
    dict(steel=4.2, angle=-40, scabbard=-39, sway=2, shoulder=(29.0, 33.0)),
    dict(steel=5.7, angle=-39, scabbard=-36, sway=3, shoulder=(29.0, 32.0)),
    dict(steel=7.3, angle=-38, scabbard=-34, sway=3, shoulder=(28.5, 31.0)),
    dict(steel=9.0, angle=-37, scabbard=-32, sway=3, shoulder=(28.0, 30.5)),
    dict(steel=10.8, angle=-35, scabbard=-30, sway=3, back=1),
    dict(steel=12.5, angle=-33, scabbard=-28, sway=3, back=1),
    dict(steel=14.2, angle=-31, scabbard=-27, sway=3, back=2),
]
WEST_PATH: Swing = {
    15: ((14.6, 30.4), -48), 16: ((16.2, 31.4), -78), 17: ((19.0, 32.8), -120), 18: ((21.8, 33.6), -165),
    19: ((22.9, 33.6), -205), 20: ((23.0, 33.2), -234), 21: ((22.7, 33.0), -252)}
WEST_SWING = {
    15: dict(scabbard=-29, sway=3, back=2), 16: dict(scabbard=-32, sway=3, back=1),
    17: dict(scabbard=-36, sway=2, back=1), 18: dict(scabbard=-40, sway=2), 19: dict(scabbard=-43, sway=2),
    20: dict(scabbard=-45, sway=3), 21: dict(scabbard=-46, sway=2)}


def west_body() -> Image.Image:
    """Idle without the hilt in front and without the scabbard along the leg."""
    im = idle("w")
    for y in range(33, 38):
        for x in range(22, 25):
            clear(im, x, y)
        put(im, 25, y, OUTLINE)
    put_all(im, [(29, 41), (30, 41), (29, 42), (30, 42), (29, 43), (30, 43), (31, 43), (30, 44), (31, 44)])
    return im


def west_frame(angle: float, scabbard: float, sway: int, steel: float | None = None, guard: Vec = (0, 0),
               shoulder: Vec = (28.0, 30.0), back: int = 0, down: bool = False, look: bool = False) -> Image.Image:
    """steel None: the sword is free and its guard is given."""
    body = sway_cape(west_body(), sway, *WEST_CAPE)
    if back:
        put_all(body, [p for p in WEST_LEFT_ARM if p[0] > 24])
        clear(body, 24, 38)
    im = body.copy()
    u = unit(angle)
    if steel is not None:
        guard = along((25.0 + back, 37.2), u, -max(steel, 1.2))
    grip = along(guard, u, -2.4)
    lay_outlined(im, sheath((27.0 + back, 38.8), scabbard, 2.0, 12.5))
    for x, y in WEST_LEFT_ARM:
        im.putpixel((x + back, y), idle("w").getpixel((x, y)))
    arm = limb(grip, shoulder)
    lay_outlined(im, arm, behind=body)
    if steel != 0:
        lay(im, blade(guard, angle, None if steel is None else steel + 0.5))
    lay_grip(im, hilt(guard, angle), fist(grip, 1), arm, body)
    if look:
        for x, y, color in [(27, 19, "e07d5c"), (28, 19, "2c0913"), (29, 19, "2c0913"), (29, 18, "f1a37f")]:
            put(im, x, y, color)
    return crouch(im) if down else im


def build_west() -> list[Image.Image]:
    frames = [idle("w")]
    for hand in [(24.6, 31.6), (23.0, 32.6)]:
        reach = idle("w")
        lay_outlined(reach, limb(hand, (29.0, 33.0)), behind=idle("w"))
        frames.append(reach)
    frames += [west_frame(**pose) for pose in WEST_PULL]
    frames += [west_frame(angle, guard=guard, **WEST_SWING[k]) for k, (guard, angle) in WEST_PATH.items()]
    frames += [sway_cape(ready("w"), 1, *WEST_CAPE), ready("w")]
    return [add_trail(im, WEST_PATH, k) for k, im in enumerate(frames)]


# --- east: the right arm is on the near side, the scabbard is behind the body ---

EAST_CAPE = (26, -1)
EAST_MOUTH = (38.0, 38.0)
EAST_SHOULDER = (31.0, 30.0)
EAST_PAULDRON = [(x, y) for y in range(23, 31) for x in range(27, 34)]
EAST_UNDER_ARM = {
    31: [OUTLINE, MAIL, MAIL, OUTLINE, RED_DARK],
    32: [OUTLINE, MAIL, MAIL, OUTLINE, RED_DARK],
    33: [OUTLINE, MAIL, MAIL, OUTLINE, RED_DARK],
    34: [OUTLINE, MAIL, MAIL, OUTLINE, RED_DARK, RED_DARK, RED_DARK, RED_DARK],
    35: [OUTLINE, MAIL, MAIL, OUTLINE, RED_DARK, RED_DARK, RED_DARK, BELT, BELT_DARK],
    36: [RED_DARK, RED_DARK, OUTLINE, BELT_DARK, BELT, BELT, BELT, BELT, BELT_DARK],
    37: [OUTLINE] * 5 + [BELT_DARK] * 3 + [RED_DARK],
    38: [RED_DARK] * 4 + [OUTLINE, RED_DARK, RED, RED, RED_DARK, OUTLINE],
    39: [RED_DARK] * 4 + [OUTLINE, RED_DARK, RED, RED, RED_DARK, OUTLINE],
    40: [OUTLINE, TRIM_DARK, TRIM, TRIM, OUTLINE, TRIM_DARK, TRIM, TRIM, OUTLINE, OUTLINE],
    41: [OUTLINE] * 9,
}


EAST_PULL = [
    dict(steel=0, angle=-128, sway=0),
    dict(steel=0, angle=-130, sway=1, down=True),
    dict(steel=0, angle=-133, sway=1, down=True, look=True),
    dict(steel=2.4, angle=-135, sway=2, down=True, look=True),
    dict(steel=3.4, angle=-136, sway=2, down=True, look=True),
    dict(steel=4.4, angle=-136, sway=2),
    dict(steel=5.5, angle=-135, sway=3),
    dict(steel=6.6, angle=-134, sway=3),
    dict(steel=7.7, angle=-133, sway=3),
    dict(steel=8.7, angle=-132, sway=3),
    dict(steel=9.7, angle=-131, sway=3),
    dict(steel=10.6, angle=-130, sway=3),
]
EAST_PATH: Swing = {
    15: ((45.2, 30.3), -121), 16: ((45.5, 31.0), -104), 17: ((45.0, 32.2), -76), 18: ((43.4, 33.4), -38),
    19: ((41.0, 34.0), 0), 20: ((39.7, 34.5), 34), 21: ((39.1, 34.5), 54)}
EAST_SWAY = {15: 3, 16: 3, 17: 2, 18: 2, 19: 2, 20: 3, 21: 2}


def east_body(with_hilt: bool = False) -> Image.Image:
    """Idle without the right arm; mail, belt and skirt are painted where it was."""
    im = idle("e")
    if not with_hilt:
        for y in range(31, 41):
            for x in range(39, 43):
                clear(im, x, y)
            put(im, 38, y, OUTLINE)
        clear(im, 38, 40)
    for y, colors in EAST_UNDER_ARM.items():
        for i, color in enumerate(colors):
            put(im, 28 + i, y, color)
    return im


def east_frame(angle: float, sway: int, steel: float | None = None, guard: Vec = (0, 0),
               down: bool = False, look: bool = False) -> Image.Image:
    """steel None: the sword is free and its guard is given."""
    body = sway_cape(east_body(), sway, *EAST_CAPE)
    im = body.copy()
    u = unit(angle)
    if steel is not None:
        guard = along(EAST_MOUTH, u, -max(steel, 1.2))
    grip = along(guard, u, -2.4)
    if steel != 0:
        lay(im, blade(guard, angle, None if steel is None else steel + 1.5), behind=body)
    put(im, 38, 38, GOLD_LIGHT)     # scabbard mouth
    put(im, 38, 39, "cd7529")
    put_all(im, [(39, 38), (39, 39), (38, 40)])
    arm = bent_arm(grip, EAST_SHOULDER)
    lay_outlined(im, arm)
    restore(im, idle("e"), EAST_PAULDRON)
    lay_grip(im, hilt(guard, angle), fist(grip, -1), arm, body)
    if look:
        for x, y, color in [(34, 19, "e07d5c"), (35, 19, "2c0913"), (36, 19, "2c0913"),
                            (34, 18, "f1a37f"), (35, 18, "f1a37f"), (36, 18, "f1a37f")]:
            put(im, x, y, color)
    return crouch(im) if down else im


def build_east() -> list[Image.Image]:
    frames = [idle("e")]
    for hand in [(36.2, 38.2), (37.8, 36.4)]:
        reach = east_body(with_hilt=True)
        lay_outlined(reach, bent_arm(hand, EAST_SHOULDER))
        restore(reach, idle("e"), EAST_PAULDRON)
        frames.append(reach)
    frames += [east_frame(**pose) for pose in EAST_PULL]
    frames += [east_frame(angle, EAST_SWAY[k], guard=guard) for k, (guard, angle) in EAST_PATH.items()]
    frames += [sway_cape(ready("e"), 1, *EAST_CAPE), ready("e")]
    return [add_trail(im, EAST_PATH, k) for k, im in enumerate(frames)]


# --- north: the sword passes in front of the body and comes out on the right ---

NORTH_SHIFT = (-2, -3)      # PixelLab centred these frames differently
NORTH_HIP = (21.0, 37.5)
NORTH_SHOULDER = (41.0, 27.5)
STANCE = 9                  # the combat stance is one more body after the generated frames 0..8
# left arm to keep in every generated body: x0, y0, x1, y1
NORTH_SLEEVE = {2: (17, 30, 20, 36), 3: (15, 29, 20, 35), 4: (14, 29, 20, 35), 5: (14, 28, 20, 33),
                6: (17, 29, 20, 33), 7: (17, 29, 20, 35), STANCE: (18, 31, 20, 36)}

# generated body, scabbard angle, then the elbow offset or the hand and blade angle
NORTH_PULL = [
    dict(i=2, scabbard=-104), dict(i=2, scabbard=-110), dict(i=3, scabbard=-118),
    dict(i=3, scabbard=-125, elbow=-4), dict(i=3, scabbard=-131, elbow=-3),
    dict(i=4, scabbard=-137, elbow=-2), dict(i=4, scabbard=-143, elbow=-1),
    dict(i=4, scabbard=-149, elbow=0), dict(i=4, scabbard=-154, elbow=1),
    dict(i=5, scabbard=-159, hand=(48.6, 32.4), angle=-157),
    dict(i=5, scabbard=-163, hand=(51.4, 31.2), angle=-160),
    dict(i=5, scabbard=-166, hand=(53.8, 30.0), angle=-164),
]
# between 16 and 17 the blade passes behind the arm: one long step, so it never disappears
NORTH_PATH: Swing = {
    15: ((52.2, 30.4), 190), 16: ((52.2, 31.2), 180), 17: ((50.8, 32.0), 138), 18: ((49.0, 32.6), 110),
    19: ((47.3, 32.9), 89), 20: ((45.9, 33.0), 74), 21: ((44.8, 33.0), 64)}
# the generated stance hides the hilt, so its arm, sword and scabbard are drawn like in the swing
NORTH_STANCE: Swing = {22: ((44.5, 33.0), 67), 23: ((44.2, 33.0), 70)}
# body, scabbard angle
NORTH_SWING = {15: (5, -164), 16: (6, -156), 17: (6, -146), 18: (6, -136), 19: (7, -126), 20: (7, -116), 21: (7, -108),
               22: (STANCE, -104), 23: (STANCE, -101)}


def is_cape(p: tuple[int, int, int, int]) -> bool:
    return bool(p[3]) and p[0] < 60 < p[2] and p[2] >= p[1] > p[0] + 12


def is_dark(p: tuple[int, int, int, int]) -> bool:
    return bool(p[3]) and max(p[:3]) <= 14


def north_body(i: int) -> Image.Image:
    """Generated body without the sword, scabbard and hand the model invented."""
    src = ready("n") if i == STANCE else moved(source(f"draw_n_{i}"), *NORTH_SHIFT)
    im = src.copy()
    x0, y0, x1, y1 = NORTH_SLEEVE[i]
    for y in range(SIZE):
        cape = [x for x in range(SIZE) if is_cape(src.getpixel((x, y)))]
        if y < 29:
            lo, hi = 19, 43
        elif y >= 47:
            lo, hi = 20, 40
        else:
            lo, hi = min(cape) - 1, max(cape) + 1
        for x in range(SIZE):
            sleeve = x0 <= x <= x1 and y0 <= y <= y1
            if not (lo <= x <= hi or sleeve):
                clear(im, x, y)
            elif 29 <= y < 47 and x in (lo, hi) and not sleeve:
                put(im, x, y, OUTLINE)
    copy_box(im, idle("n"), range(0, SIZE), range(48, 56))  # both boots stay planted
    copy_box(im, idle("n"), range(0, 31), range(47, 48))
    put_all(im, [(x, 47) for x in range(35, SIZE) if is_cape(im.getpixel((x, 46)))])    # hem
    for y in range(y0 - 1, y1 + 2):
        for x in range(x0 - 1, x1 + 2):
            if im.getpixel((x, y))[3] == 0 and any(
                    im.getpixel(q)[3] and not is_dark(im.getpixel(q)) for q in around(x, y)):
                put(im, x, y, OUTLINE)
    return drop_grey_noise(im, low=40)


def north_elbow(push: int) -> Piece:
    """Left elbow of frame 3 mirrored to the right side and joined to the shoulder."""
    body = north_body(3)
    x0, y0, x1, y1 = NORTH_SLEEVE[3]
    pixels = {(x, y): body.getpixel((x, y)) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)}
    elbow = {(62 - x + push, y): bytes(p[:3]).hex() for (x, y), p in pixels.items() if p[3] and not is_dark(p)}
    return {**limb((43.5 + push, 31.0), (40.5, 28.5), glove=0, bracer=0, trim=0, half=1.3), **elbow}


def north_reach(gone: bool) -> Image.Image:
    """Idle with the right forearm going behind the cape: half of it or the whole."""
    im = idle("n")
    if gone:
        for y in range(36, 41):
            for x in range(42, 46):
                clear(im, x, y)
        put_all(im, [(42, 36), (43, 36), (42, 37), (42, 38), (42, 39), (42, 40)])
        return im
    for y in range(36, 42):
        clear(im, 45, y)
    for y in range(38, 42):
        for x in range(43, 46):
            clear(im, x, y)
        put(im, 42, y, OUTLINE)
    put_all(im, [(44, 36), (44, 37), (43, 38)])
    return im


def north_frame(i: int, scabbard: float, elbow: int | None = None,
                hand: Vec | None = None, angle: float = 0) -> Image.Image:
    body = north_body(i)
    im = body.copy()
    lay_outlined(im, sheath(NORTH_HIP, scabbard, 0.0, 12.5), behind=body)
    if elbow is not None:
        lay_outlined(im, north_elbow(elbow), behind=body)
    if hand:
        guard = along(hand, unit(angle), 2.4)
        lay(im, blade(guard, angle), behind=body)
        arm = limb(hand, NORTH_SHOULDER)
        lay_outlined(im, arm, behind=body)
        lay_grip(im, hilt(guard, angle), fist(hand, -1), arm, body, behind=body)
    return im


def build_north() -> list[Image.Image]:
    hint = north_reach(gone=True)       # the tip of the scabbard shows from under the cape
    lay_outlined(hint, sheath(NORTH_HIP, -99, 0.0, 12.0), behind=north_reach(gone=True))
    frames = [idle("n"), north_reach(gone=False), hint]
    frames += [north_frame(**pose) for pose in NORTH_PULL]
    for k, (guard, angle) in {**NORTH_PATH, **NORTH_STANCE}.items():
        i, scabbard = NORTH_SWING[k]
        frames.append(north_frame(i, scabbard, hand=along(guard, unit(angle), -2.4), angle=angle))
    return [add_trail(im, NORTH_PATH, k) for k, im in enumerate(frames)]


# --- south: generated key frames, the rest is assembled from their pieces ------

# Pieces of the generated frames: row -> columns.
ARM_5 = {31: range(23, 27), 32: range(22, 28), 33: range(21, 29), 34: range(21, 31),
         35: range(23, 31), 36: range(25, 31), 37: range(26, 30)}
GUARD_5 = {y: range(31, 32) for y in range(33, 39)}
ARM_6 = {30: range(20, 24), 31: range(19, 24), 32: range(18, 25), 33: range(18, 25), 34: range(19, 25),
         35: range(20, 26), 36: range(20, 26), 37: range(21, 26), 38: range(21, 26)}
BRACER_6 = {y: ARM_6[y] for y in range(30, 35)}
GUARD_6 = {y: range(26, 27) for y in range(33, 38)}
SOUTH_SHOULDER = (22.5, 28.0)
HEAD_BOX = (22, 6, 42, 23)

SOUTH_PATH: Swing = {
    15: ((19.2, 35.4), 7), 16: ((18.6, 35.5), 18), 17: ((18.3, 35.5), 37), 18: ((18.3, 35.3), 62),
    19: ((18.5, 35.0), 87), 20: ((19.0, 34.7), 105), 21: ((19.5, 34.5), 116)}
# elbow, scabbard angle (None: it hangs as in idle), shift of the left side of the cape
SOUTH_SWING = {
    15: ((14.8, 29.6), -14, 0), 16: ((15.2, 30.0), -24, 0), 17: ((16.2, 30.4), -36, 0), 18: ((17.6, 30.8), -48, -1),
    19: ((19.2, 31.0), -58, -1), 20: ((20.6, 31.2), None, -1), 21: ((21.8, 31.4), None, -1)}
# offset of BRACER_6 while the forearm keeps its direction; later the bracer is drawn
SOUTH_BRACER = {15: (-6, 0), 16: (-6, 0), 17: (-6, 1), 18: (-5, 2)}


def south_source() -> dict[int, Image.Image]:
    f = {i: moved(drop_grey_noise(source(f"draw_s_{i}")), 0, -1) for i in range(9)}
    put(f[6], 20, 38, OUTLINE)      # pommel: a lone white pixel becomes gold, next to the hand
    put(f[6], 21, 37, GOLD)
    return f


def cut_out(src: Image.Image, rows: dict[int, range], dx: int, dy: int) -> Piece:
    """Piece of a generated frame moved by dx, dy."""
    pixels = {(x + dx, y + dy): src.getpixel((x, y)) for y, xs in rows.items() for x in xs}
    return {p: "%02x%02x%02x" % color[:3] for p, color in pixels.items() if color[3]}


def hide_hanging_scabbard(im: Image.Image) -> None:
    for y in range(40, 45):
        for x in range(39, 42):
            if im.getpixel((x, y))[3]:
                put(im, x, y, OUTLINE)


def south_scabbard(im: Image.Image, x0: int, y0: int, length: int, slope: float) -> None:
    """Scabbard going right from the left hand, 2 px thick plus outline."""
    tops = {x0 + i: y0 + int(i * slope + 0.5) for i in range(length)}
    x_end = x0 + length
    for x, y in tops.items():
        put_all(im, [(x, y - 1), (x, y + 2)])
    y_last = tops[x_end - 1]
    put_all(im, [(x_end, y_last), (x_end, y_last + 1)])
    for x, y in tops.items():
        chape = x >= x_end - 2
        put(im, x, y, "da8632" if chape else LEATHER_LIGHT)
        put(im, x, y + 1, TRIM_DARK if chape else LEATHER_DARK)


def south_blade(im: Image.Image, x0: int, x1: int, y0: int, y1: int, glint: int) -> None:
    """Visible part of the blade between the guard (x0) and the scabbard mouth (x1)."""
    for x in range(x0, x1 + 1):
        y = y0 + int((y1 - y0) * (x - x0) / max(1, x1 - x0) + 0.5)
        put(im, x, y - 1, "45445c")
        put(im, x, y, STEEL_LIGHT if x == glint and x1 > x0 else "e7f3f8")
        put(im, x, y + 1, "e7f3f8" if x == glint else STEEL_MID)
        put(im, x, y + 2, MAIL)


def south_clean(f5: Image.Image) -> Image.Image:
    """Frame 5 without the steel painted in place of the scabbard; cape restored."""
    im = f5.copy()
    for y in range(37, 41):
        for x in range(40, 54):
            if x > 46:
                clear(im, x, y)
            else:
                put(im, x, y, OUTLINE)
    put_all(im, [(43, 37), (44, 37), (45, 38), (45, 39)], CAPE_DARK)
    put_all(im, [(44, 38), (44, 39), (44, 40), (45, 40)], CAPE_LIGHT)
    clear(im, 46, 37)
    put(im, 47, 41, OUTLINE)
    hide_hanging_scabbard(im)
    return im


def south_without_arm(base: Image.Image, f8: Image.Image) -> Image.Image:
    """Cleaned frame 5 with the right forearm and guard gone, tabard behind restored."""
    im = base.copy()
    put_all(im, [(x, y) for y in range(31, 38) for x in range(23, 31)] + [(22, 33), (22, 34)])
    copy_box(im, f8, range(27, 35), range(28, 41))
    return im


def south_left_arm_out(bare: Image.Image, f6: Image.Image, f8: Image.Image) -> Image.Image:
    """Left hand pushes the scabbard back: arm of frame 8, cape of frame 6."""
    im = bare.copy()
    copy_box(im, f8, range(35, 43), range(28, 41))
    copy_box(im, f8, range(43, 54), range(28, 36))
    copy_box(im, f6, range(43, 54), range(36, 47))
    hide_hanging_scabbard(im)
    return im


def south_left_cape(im: Image.Image, dx: int) -> None:
    """Move the strip of the cape behind the right arm."""
    if not dx:
        return
    x0, y0, x1, y1 = box = (17, 34, 25, 48)
    strip = im.crop(box)
    im.paste((0, 0, 0, 0), box)
    for y in range(y0, y1):
        for x in range(x1 - 2, x1):
            im.putpixel((x, y), strip.getpixel((x - x0, y - y0)))
    im.alpha_composite(strip, (x0 + dx, y0))


def south_pauldron(im: Image.Image, src: Image.Image) -> None:
    points = [(x, y) for y in range(22, 29) for x in range(21, 28)]
    restore(im, src, [p for p in points if src.getpixel(p)[3] and max(src.getpixel(p)[:3]) > 20])


def south_sleeve(im: Image.Image, body: Image.Image, elbow: Vec) -> Piece:
    sleeve = limb(elbow, SOUTH_SHOULDER, glove=0, bracer=0, trim=0, half=1.9)
    lay_outlined(im, sleeve)
    south_pauldron(im, body)
    return sleeve


def south_pull(body: Image.Image, src: Image.Image, arm: dict[int, range], guard: dict[int, range], dx: int, dy: int,
               steel: tuple[int, int, int, int, int], scabbard: tuple[int, int, int, float],
               elbow: Vec | None = None) -> Image.Image:
    """Arm and guard of a generated frame moved by dx, dy; steel: x0, x1, y0, y1, glint."""
    im = body.copy()
    south_scabbard(im, *scabbard)
    south_blade(im, *steel)
    if elbow:
        south_sleeve(im, body, elbow)
        lay(im, outline(cut_out(src, arm, dx, dy)))
    lay(im, cut_out(src, arm, dx, dy))
    lay(im, cut_out(src, guard, dx, dy))
    return im


def south_look_down(im: Image.Image, f4: Image.Image) -> Image.Image:
    """Lower the body and take the head of the generated frame with lowered eyes."""
    im = crouch(im)
    im.paste((0, 0, 0, 0), HEAD_BOX)
    im.alpha_composite(f4.crop(HEAD_BOX), HEAD_BOX[:2])
    return im


def south_reach(body: Image.Image, elbow: Vec, hand: Vec) -> Image.Image:
    im = body.copy()
    south_sleeve(im, body, elbow)
    lay_outlined(im, limb(hand, elbow, half=2.0))
    return im


def south_idle_without_arm() -> Image.Image:
    im = idle("s")
    for y in range(29, 42):
        put_all(im, [(x, y) for x in range(19, 26) if im.getpixel((x, y))[3] and not (y > 40 and x < 21)])
        if 32 < y < 41:
            clear(im, 19, y)
    return im


def south_skirt(f1: Image.Image) -> Image.Image:
    """Frame 1 lost the skirt on the left: bring it back everywhere except around the glove."""
    im = f1.copy()
    glove = {(x, y) for y in range(35, 39) for x in range(25, 30) if max(f1.getpixel((x, y))[:3]) > 24}
    near = glove | {q for p in glove for q in around(*p)}
    dark = [(x, y) for y in range(36, 41) for x in range(24, 31) if max(f1.getpixel((x, y))[:3]) <= 24]
    restore(im, idle("s"), [p for p in dark if p not in near])
    return im


def south_swing(k: int, body: Image.Image, f6: Image.Image) -> Image.Image:
    guard, angle = SOUTH_PATH[k]
    elbow, scabbard, cape = SOUTH_SWING[k]
    body = body.copy()
    south_left_cape(body, cape)
    im = body.copy()
    if scabbard is not None:
        hide_hanging_scabbard(im)
        lay_outlined(im, sheath((38.6, 38.0), scabbard, 1.8, 10.2))
    grip = along(guard, unit(angle), -2.4)
    sleeve = south_sleeve(im, body, elbow)
    forearm = cut_out(f6, BRACER_6, *SOUTH_BRACER[k]) if k in SOUTH_BRACER else limb(grip, elbow, half=2.0)
    lay_outlined(im, forearm)
    lay(im, blade(guard, angle))
    wrist = unit(math.degrees(math.atan2(grip[1] - elbow[1], elbow[0] - grip[0])))
    glove = limb(grip, along(grip, wrist, 1.0), bracer=0, trim=0, half=1.9)
    lay_grip(im, hilt(guard, angle), glove, {**sleeve, **forearm}, body)

    head = {(x, y) for y in range(6, 24) for x in range(24, 41) if im.getpixel((x, y))[3]}
    front = head | set(blade(guard, angle)) | set(hilt(guard, angle)) | set(forearm) | set(outline(forearm))
    return add_trail(im, SOUTH_PATH, k, front)


def build_south() -> list[Image.Image]:
    f = south_source()
    base = south_clean(f[5])
    bare = south_without_arm(base, f[8])
    out = south_left_arm_out(bare, f[6], f[8])
    free = bare.copy()                              # after the draw: left arm and cape of frame 7
    copy_box(free, f[7], range(35, 54), range(28, 48))

    first = f[1].copy()                             # frame 1 without the right arm
    copy_box(first, bare, range(23, 32), range(29, 41))
    put_all(first, [(22, y) for y in range(32, 38)])

    three = base.copy()                             # 3 px of steel, the arm is still in place
    south_scabbard(three, 40, 38, 8, 0.4)
    south_blade(three, 32, 34, 35, 35, glint=33)

    frames = [
        idle("s"),
        south_reach(south_idle_without_arm(), (22.6, 32.2), (24.6, 38.8)),
        south_skirt(f[1]),
        south_reach(first, (25.0, 31.8), (29.4, 36.8)),
        f[2],
        f[4],
        south_look_down(south_pull(bare, f[5], ARM_5, GUARD_5, 2, 0, (34, 34, 35, 35, 34), (40, 38, 8, 0.5)), f[4]),
        south_look_down(south_pull(bare, f[5], ARM_5, GUARD_5, 1, 0, (33, 34, 35, 35, 33), (40, 38, 8, 0.45)), f[4]),
        three,
        south_pull(bare, f[5], ARM_5, GUARD_5, -1, 0, (31, 34, 35, 35, 33), (40, 38, 8, 0.35)),
        south_pull(bare, f[5], ARM_5, GUARD_5, -2, -1, (30, 34, 34, 35, 32), (40, 38, 8, 0.3)),
        south_pull(out, f[5], ARM_5, GUARD_5, -3, -1, (29, 36, 34, 35, 33), (41, 38, 8, 0.25)),
        south_pull(out, f[6], ARM_6, GUARD_6, 0, -1, (27, 36, 33, 35, 30), (41, 38, 8, 0.2)),
        south_pull(out, f[6], ARM_6, GUARD_6, -3, -1, (24, 36, 33, 35, 28), (41, 38, 8, 0.2), elbow=(18.3, 28.6)),
        south_pull(out, f[6], ARM_6, GUARD_6, -6, 0, (21, 36, 34, 35, 26), (41, 38, 8, 0.2), elbow=(15.6, 29.4)),
    ]
    frames += [south_swing(k, out if k == 15 else free, f[6]) for k in SOUTH_PATH]
    frames += [sway_cape(ready("s"), 1, 43, 1), ready("s")]
    return frames[:-2] + [add_trail(frames[-2], SOUTH_PATH, 22), frames[-1]]


# --- export -----------------------------------------------------------------

def save_strip(frames: list[Image.Image], path: Path) -> None:
    strip = Image.new("RGBA", (SIZE * len(frames), SIZE))
    for i, frame in enumerate(frames):
        strip.paste(frame, (i * SIZE, 0))
    strip.save(path)


def save_preview(sides: dict[str, list[Image.Image]], path: Path, scale: int = 6) -> None:
    """2x2 grid: south, west / east, north."""
    cell = SIZE * scale
    pages = []
    for i in range(len(sides["s"])):
        page = Image.new("RGBA", (cell * 2, cell * 2), (70, 74, 82, 255))
        for k, side in enumerate("swen"):
            big = sides[side][i].resize((cell, cell), Image.NEAREST)
            page.alpha_composite(big, (k % 2 * cell, k // 2 * cell))
        pages.append(page.convert("RGB"))
    # GIF counts time in 10 ms steps: round the running total, so the whole length stays exact
    ends = [0.0]
    for i in range(len(pages)):
        ends.append(ends[-1] + 100 / PHASE_FPS[max(k for k in PHASE_FPS if k <= i)])
    durations = [10 * (round(b) - round(a)) for a, b in zip(ends, ends[1:])]
    durations[0] = durations[-1] = HOLD_MS
    pages[0].save(path, save_all=True, append_images=pages[1:], duration=durations, loop=0)


if __name__ == "__main__":
    animation = {"s": build_south(), "e": build_east(), "n": build_north(), "w": build_west()}
    for side, frames in animation.items():
        assert len(frames) == FRAMES, (side, len(frames))
        save_strip(frames, GM / f"spr_hero_draw_{side}_strip{FRAMES}.png")
        frames[-1].save(GM / f"spr_hero_ready_{side}.png")
    save_preview(animation, PREVIEW)
    print({side: len(frames) for side, frames in animation.items()})
