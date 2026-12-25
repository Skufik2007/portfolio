"""Generates JunkData.lua and preview/junk.html from models/junk.json (props) and models/junk_layout.json (places).

The junkyard around the plots is data: a prop is a small model of 3 to 26 parts, the layout says where the props
stand. Server/Junkyard.lua builds both. The generator stops the build when a prop is broken, when junk stands in
the way (walkways, pads, booths, the range, the road) or when there are too many parts.

Kinds of places in the layout (at is [x, z] or [x, y, z]):
  prop   a model from junk.json: yaw, tilt [x, z], scale, paint, text (for its signs), far (small details are left
         out), sink (the prop stands on the mounds around it, that many studs deep, and leans with the slope)
  mound  [radius, height]: the top of a big ball sunk into the ground. litter [count, scale] sticks junk into the
         side that looks at "face" (degrees, 0 is +Z), smoke adds a thin smoke column
  patch  [width, length]: a flat piece of ground with the given top; form: slab (default), disc or puddle
  trash  [width, length, count]: small flat rubbish thrown over a rectangle, nothing to stumble over
"""
import json
import math
import random
import re
import sys
from pathlib import Path

try:  # imported by build.py as part of the "tools" package
    from tools import gen_lines as gl
    from tools import gen_models as gm
except ImportError:  # run as "py tools/gen_junk.py": tools/ is sys.path[0]
    import gen_lines as gl
    import gen_models as gm

ROOT = gm.ROOT
PROPS = ROOT / "models" / "junk.json"
LAYOUT = ROOT / "models" / "junk_layout.json"
LUA_OUT = ROOT / "src" / "ServerScriptService" / "Server" / "JunkData.lua"
HTML_OUT = ROOT / "preview" / "junk.html"

PROP_PARTS_MAX = 26
SIGN_MAX_CHARS = 60
SCALE_RANGE = (0.5, 3)
FAR_VOLUME = 3.0  # cubic studs: smaller details of a "far" prop are left out
GROUPS = ("plot", "wild", "world", "yard")
GROUND = {"mound": 2, "patch": 2, "trash": 3}  # places that are not props: how many numbers they take
BUDGET = {"plot": 120, "wild": 45, "slot": 48, "world": 760, "yard": 220}

Box = tuple[tuple[float, float, float], tuple[float, float, float]]

FLAT_TOP, TRASH_TOP, OVERHEAD = 0.25, 0.6, 25  # lower and higher things are in nobody's way
# Plot-local boxes that must stay free of junk: ((x0, x1), (z0, z1), name).
ALWAYS_FREE = [
    ((-8.5, 6.8), (-59, 59), "central aisle"),
    ((-36.3, -21.4), (-53, 34), "aisle between lines 1 and 3"),
    ((19.7, 34.6), (-53, 34), "aisle between lines 2 and 4"),
    ((-55.5, -49.4), (-53, 32), "aisle left of line 3"),
    ((47.7, 55), (-53, 34), "aisle right of line 4"),
    ((-37.2, 34), (33.5, 58.5), "upgrade pads, garage pad, workbench, orders board"),
    ((34, 44), (34, 48), "door of the director's office"),
    ((26, 46), (47.5, 59), "grandpa's bench and the kennel"),
    ((-54.5, -37.2), (46.5, 58.5), "front of the bureau, crates and the barrow"),
    ((-18, 18), (58, 80), "entrance and the camera behind the player"),
    ((55, 65), (-13, -3), "target pad"),
    ((55.5, 69), (-59, -13.2), "right wall: posters, departure board, inspector, reference"),
    ((-69, -55.5), (-59, -20), "left wall: posters, reports desk"),
    ((-67, -55), (-2, 10), "test pad"),
    ((-64.5, -55), (17, 23), "coffee machine"),
    ((-68.5, -65.5), (50.5, 53.5), "left mast"),
    ((65.5, 68.5), (50.5, 53.5), "right mast"),
]
RANGE_FREE = ((-62, 62), (-160, -60), "range")
SLOT_REGION = ((-7.2, 5.5), (-47, 22.8))  # an empty line place: x from the line axis, plot-local z
ROAD = (322, 65.5)  # |x| and z where the road starts
YARD = ((58.3, 121.7), (144.3, 191.7))  # the junkyard of the intro, inside its fence
YARD_FREE = [((84, 96), (144, 158), "gate of the junkyard"), ((78, 82), (149, 153), "fire barrel")]

# What sticks out of a mound: shape, size, color, material.
LITTER = [
    ("Block", (5.2, 0.35, 4.2), [150, 156, 150], "DiamondPlate"),
    ("Block", (4.4, 0.35, 5.6), [120, 150, 165], "Metal"),
    ("Block", (2.7, 5.4, 2.5), [214, 214, 206], "SmoothPlastic"),
    ("Cylinder", (1.2, 3.6, 3.6), [40, 40, 43], "Rubber"),
    ("Block", (5.0, 0.35, 4.2), [186, 158, 80], "Metal"),
    ("Cylinder", (3.3, 2.3, 2.3), [66, 100, 134], "Metal"),
    ("Block", (0.9, 1.0, 8.0), [134, 74, 44], "CorrodedMetal"),
    ("Block", (3.6, 1.0, 6.2), [180, 174, 160], "Fabric"),
    ("Block", (2.6, 2.4, 2.5), [176, 138, 92], "Cardboard"),
    ("Block", (4.9, 0.35, 4.4), [150, 62, 48], "Metal"),
    ("Cylinder", (1.2, 3.4, 3.4), [54, 53, 54], "Rubber"),
    ("Block", (3.4, 2.6, 2.1), [116, 74, 46], "Wood"),
    ("Block", (5.6, 0.35, 3.8), [104, 128, 96], "Metal"),
    ("Block", (1.0, 0.3, 7.6), [138, 124, 104], "Wood"),
]
# Small rubbish on the ground, the same fields.
TRASH = [
    ("Block", (2.2, 0.08, 1.6), [176, 138, 92], "Cardboard"),
    ("Block", (1.5, 0.05, 1.1), [206, 202, 188], "SmoothPlastic"),
    ("Block", (0.6, 0.12, 3.4), [138, 124, 104], "Wood"),
    ("Cylinder", (1.0, 0.4, 0.4), [64, 118, 74], "SmoothPlastic"),
    ("Block", (2.0, 0.07, 1.4), [134, 74, 44], "CorrodedMetal"),
    ("Cylinder", (0.6, 0.38, 0.38), [176, 62, 50], "Metal"),
    ("Block", (1.7, 0.07, 1.3), [120, 150, 165], "Metal"),
    ("Block", (0.4, 0.1, 2.6), [92, 54, 38], "CorrodedMetal"),
]


# ---------------------------------------------------------------- constants of the game


def config_numbers(name: str) -> list[float]:
    """The numbers of "Config.<name> = ..." in TycoonConfig.lua."""
    m = re.search(rf"^Config\.{name}\s*=\s*(.+)$", gl.CONFIG_LUA.read_text(encoding="utf-8"), re.M)
    if not m:
        raise SystemExit(f"{gl.CONFIG_LUA.name}: cannot find Config.{name}")
    return [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", m.group(1).split("--")[0])]


def plot_centers() -> list[float]:
    count, spacing = config_numbers("PlotCount")[0], config_numbers("PlotSpacing")[0]
    return [(i - (count - 1) / 2) * spacing for i in range(int(count))]


def garage_free() -> list:
    """Free only once the garage is built: the line places and the booths."""
    line_x = config_numbers("LineX")
    return [
        *(((x - 7.2, x + 5.5), (-47, 23), f"line {i + 1}") for i, x in enumerate(line_x)),
        *(((x - 3, x + 9.2), (22.8, 29.2), f"console and pad of line {i + 1}") for i, x in enumerate(line_x)),
        ((-54.6, -37.4), (34.4, 46), "bureau"),
        ((43.2, 53), (37.2, 46.8), "director's office"),
    ]


# ---------------------------------------------------------------- math


def mat_mul(a: list, b: list) -> list:
    return [[sum(a[i][k] * b[k][j] for k in range(3)) for j in range(3)] for i in range(3)]


def mat_vec(m: list, v) -> list[float]:
    return [sum(m[i][k] * v[k] for k in range(3)) for i in range(3)]


def to_euler(m: list) -> list[float]:
    """Degrees (x, y, z) such that CFrame.Angles(x, y, z) has the matrix m."""
    y = math.asin(max(-1, min(1, m[0][2])))
    return [math.degrees(a) for a in (math.atan2(-m[1][2], m[2][2]), y, math.atan2(-m[0][1], m[0][0]))]


def lean_to(normal: list[float]) -> list:
    """The shortest turn that takes the Y axis to the unit vector normal."""
    a, b, c = normal
    k = 1 / (1 + b)
    return [[1 - a * a * k, a, -a * c * k], [-a, b, -c], [-a * c * k, c, 1 - c * c * k]]


def part_box(p: dict) -> Box:
    """World box of a placed part (its rotation is the matrix "m")."""
    sx, sy, sz = p["size"]
    if p["shape"] == "Ball":
        ext = [min(sx, sy, sz) / 2] * 3
    elif p["shape"] == "Oval":
        ext = [math.sqrt(sum((p["m"][i][j] * p["size"][j] / 2) ** 2 for j in range(3))) for i in range(3)]
    elif p["shape"] == "Cylinder":
        radius = min(sy, sz) / 2
        ext = [abs(p["m"][i][0]) * sx / 2 + radius * math.sqrt(max(0, 1 - p["m"][i][0] ** 2)) for i in range(3)]
    else:
        ext = [sum(abs(p["m"][i][j]) * p["size"][j] / 2 for j in range(3)) for i in range(3)]
    x, y, z = p["pos"]
    return (x - ext[0], y - ext[1], z - ext[2]), (x + ext[0], y + ext[1], z + ext[2])


def above_ground(p: dict) -> Box:
    """The box of the part of p that is above the ground: a sunk ball is much narrower there."""
    lo, hi = part_box(p)
    if p["shape"] == "Ball" and p["pos"][1] < 0:
        ring = math.sqrt(max(0, (min(p["size"]) / 2) ** 2 - p["pos"][1] ** 2))
        x, _, z = p["pos"]
        return (x - ring, 0, z - ring), (x + ring, hi[1], z + ring)
    return lo, hi


# ---------------------------------------------------------------- layout -> placed things


def mound_ball(item: dict) -> tuple[list[float], float]:
    """Centre and radius of the ball whose top is the mound."""
    radius, height = item["mound"]
    ball = (radius * radius + height * height) / (2 * height)
    return [item["at"][0], height - ball, item["at"][-1]], ball


def surface(mounds: list[dict], x: float, z: float) -> tuple[float, list[float]]:
    """Height of the highest mound at (x, z) and its normal there; flat ground when there is none."""
    top, normal = 0.0, [0.0, 1.0, 0.0]
    for item in mounds:
        (cx, cy, cz), ball = mound_ball(item)
        rest = ball * ball - (x - cx) ** 2 - (z - cz) ** 2
        if rest > 0 and cy + math.sqrt(rest) > top:
            top = cy + math.sqrt(rest)
            normal = [(x - cx) / ball, math.sqrt(rest) / ball, (z - cz) / ball]
    return top, normal


def make_litter(item: dict, rng: random.Random) -> list[dict]:
    """Junk sticking out of the visible side of a mound."""
    (cx, cy, cz), ball = mound_ball(item)
    count, scale = item["litter"]
    edge = math.acos(max(-1, min(1, -cy / ball)))  # from the top of the ball to the ground line
    kinds = rng.sample(range(len(LITTER)), len(LITTER))
    out = []
    for i in range(int(count)):
        shape, size, color, material = LITTER[kinds[i % len(LITTER)]]
        # even steps along the visible half circle, jittered: random places alone make clumps
        turn = math.radians(item.get("face", 0) - 95 + 190 * (i + rng.uniform(0.1, 0.9)) / count)
        polar = edge * rng.uniform(0.15, 0.92)
        normal = [math.sin(polar) * math.sin(turn), math.cos(polar), math.sin(polar) * math.cos(turn)]
        grow = scale * rng.uniform(0.85, 1.25)
        tilt = gm._rot_matrix([rng.uniform(-38, 38), rng.uniform(0, 360), rng.uniform(-38, 38)])
        lift = ball + size[1] * grow * rng.uniform(-0.05, 0.25)
        out.append({
            "name": "Litter", "shape": shape, "size": [round(s * grow, 2) for s in size],
            "pos": [round(c + n * lift, 2) for c, n in zip((cx, cy, cz), normal)],
            "m": mat_mul(lean_to(normal), tilt), "color": color, "material": material,
        })
    return out


def make_trash(item: dict, rng: random.Random) -> list[dict]:
    """Rubbish thrown over a rectangle, spread evenly: one piece in every step of its long side."""
    width, length, count = item["trash"]
    kinds = rng.sample(range(len(TRASH)), len(TRASH))
    out = []
    for i in range(int(count)):
        shape, size, color, material = TRASH[kinds[i % len(TRASH)]]
        height = min(size[1], size[2]) if shape == "Cylinder" else size[1]
        x = item["at"][0] + width * rng.uniform(-0.5, 0.5)
        z = item["at"][-1] + length * ((i + rng.uniform(0.1, 0.9)) / count - 0.5)
        out.append({
            "name": "Trash", "shape": shape, "size": list(size),
            "pos": [round(x, 2), round(item.get("top", 0.08) + height / 2, 3), round(z, 2)],
            "m": gm._rot_matrix([0, rng.uniform(0, 360), rng.uniform(-2, 2)]), "color": color, "material": material,
        })
    return out


def ground_parts(item: dict, rng: random.Random) -> list[dict]:
    """The parts of a mound (with its litter), of a flat patch or of scattered trash."""
    if "trash" in item:
        return make_trash(item, rng)
    look = {"color": item["color"], "material": item["material"]}
    if "mound" in item:
        center, ball = mound_ball(item)
        mound = {"name": "Mound", "shape": "Ball", "size": [round(2 * ball, 2)] * 3, "pos": [round(c, 2) for c in center],
                 "m": gm._rot_matrix([0, 0, 0]), "solid": True, **look}
        if item.get("smoke"):
            mound["smoke"] = True
        return [mound] + (make_litter(item, rng) if "litter" in item else [])
    (width, length), top, form = item["patch"], item.get("top", 0.09), item.get("form", "slab")
    shape, size, rot = {
        "slab": ("Block", [width, 0.2, length], [0, item.get("yaw", 0), 0]),
        "disc": ("Cylinder", [0.2, width, length], [0, 0, 90]),
        "puddle": ("Oval", [width, 0.2, length], [0, item.get("yaw", 0), 0]),
    }[form]
    part = {"name": form.capitalize(), "shape": shape, "size": size, "pos": [item["at"][0], round(top - 0.1, 3), item["at"][-1]],
            "m": gm._rot_matrix(rot), **look}
    if "reflect" in item:
        part["reflect"] = item["reflect"]
    return [part]


def resolve(layout: dict) -> dict:
    """Turns the layout into plain places: props with a position and a matrix, and single parts."""
    def group(name: str, items: list) -> list[dict]:
        mounds = [item for item in items if "mound" in item]
        out = []
        for index, item in enumerate(items):
            where = f"{name}[{index}] {item.get('prop') or next(k for k in GROUND if k in item)} at {item['at']}"
            if "prop" not in item:
                rng = random.Random(f"{name}{index}")
                out += [{"where": where, "part": part} for part in ground_parts(item, rng)]
                continue
            at = item["at"]
            x, y, z = (at[0], 0, at[1]) if len(at) == 2 else at
            tilt = item.get("tilt", [0, 0])
            matrix = mat_mul(gm._rot_matrix([0, item.get("yaw", 0), 0]), gm._rot_matrix([tilt[0], 0, tilt[1]]))
            if "sink" in item:
                height, normal = surface(mounds, x, z)
                y = round(height - item["sink"], 2)
                matrix = mat_mul(lean_to(normal), matrix)
            place = {k: item[k] for k in ("prop", "scale", "paint", "far", "text") if k in item}
            out.append({"where": where, "at": [x, y, z], "m": matrix, **place})
        return out

    done = {name: group(name, layout[name]) for name in GROUPS}
    done["slots"] = [group(f"slot {i + 1}", items) for i, items in enumerate(layout["slots"])]
    done["paints"] = layout["paints"]
    return done


def tint(color: list[int], factor: float) -> list[int]:
    return [min(255, round(c * factor)) for c in color]


def expand(props: dict, paints: dict, place: dict, shift: int = 0) -> list[dict]:
    """The parts of one place, as Junkyard.lua builds them. Plots shift the paints along the palette."""
    if "part" in place:
        return [place["part"]]
    scale, names = place.get("scale", 1), list(paints)
    paint = paints[names[(names.index(place["paint"]) + shift) % len(names)]] if "paint" in place else None
    out = []
    for p in props[place["prop"]]["parts"]:
        size = [s * scale for s in p["size"]]
        if place.get("far") and size[0] * size[1] * size[2] < FAR_VOLUME:
            continue
        pos = mat_vec(place["m"], [c * scale for c in p["pos"]])
        q = {k: v for k, v in p.items() if k not in ("rot", "paint")}
        q |= {"size": size, "pos": [a + b for a, b in zip(pos, place["at"])],
              "m": mat_mul(place["m"], gm._rot_matrix(p.get("rot", [0, 0, 0])))}
        if "paint" in p:
            q["color"] = tint(paint or p["color"], p["paint"])
        if "sign" in p and "text" in place:
            q["sign"] = {**p["sign"], "text": place["text"]}
        out.append(q)
    return out


# ---------------------------------------------------------------- validation


def check_text(where: str, text, errors: list[str]) -> None:
    if not isinstance(text, str) or not text or len(text) > SIGN_MAX_CHARS:
        errors.append(f"{where}: the text must be 1..{SIGN_MAX_CHARS} characters")
    elif "—" in text or "–" in text:
        errors.append(f"{where}: no long dashes in texts")


def check_prop(key: str, prop, errors: list[str]) -> None:
    if not isinstance(prop, dict) or not isinstance(prop.get("title"), str) or not isinstance(prop.get("parts"), list) \
            or not prop["parts"]:
        errors.append(f"{key}: a prop needs a title and a non-empty list of parts")
        return
    if len(prop["parts"]) > PROP_PARTS_MAX:
        errors.append(f"{key}: {len(prop['parts'])} parts, at most {PROP_PARTS_MAX}")
    for part in prop["parts"]:
        if not gm.check_common_part(part, key, gm.allowed_materials(), errors):
            continue
        where = f"{key}: {part['name']}"
        if part["shape"] == "Ball" and len(set(part["size"])) != 1:
            errors.append(f"{where}: Ball needs three equal size values")
        if part["shape"] == "Oval" and part.get("solid"):
            errors.append(f"{where}: an Oval collides as a box, so it must not be solid")
        if "paint" in part and (not gm.is_num(part["paint"]) or not 0.3 <= part["paint"] <= 1.5):
            errors.append(f"{where}: paint must be a number 0.3..1.5")
        if "reflect" in part and (not gm.is_num(part["reflect"]) or not 0 <= part["reflect"] <= 1):
            errors.append(f"{where}: reflect must be a number 0..1")
        if "sign" in part:
            gl.check_sign(where, part["sign"], errors)
            check_text(where, part["sign"].get("text"), errors)
        if "light" in part:
            gl.check_light(where, part["light"], "junk", errors)


def check_item(where: str, item, props: dict, layout: dict, errors: list[str]) -> bool:
    if not isinstance(item, dict) or not isinstance(item.get("at"), list) or len(item["at"]) not in (2, 3) \
            or not all(gm.is_num(v) for v in item["at"]):
        errors.append(f"{where}: at must be [x, z] or [x, y, z]")
        return False
    if "prop" in item:
        where = f"{where} ({item['prop']})"
        if item["prop"] not in props:
            errors.append(f"{where}: no such prop")
            return False
        if not SCALE_RANGE[0] <= item.get("scale", 1) <= SCALE_RANGE[1]:
            errors.append(f"{where}: scale must be in {SCALE_RANGE}")
        if "paint" in item and item["paint"] not in layout["paints"]:
            errors.append(f"{where}: no such paint {item['paint']!r}")
            return False
        if "text" in item:
            check_text(where, item["text"], errors)
        return True
    kinds = [k for k, n in GROUND.items() if gm.num_list(item.get(k), n)]
    if len(kinds) != 1:
        errors.append(f"{where}: needs prop, mound [radius, height], patch [width, length] or trash [width, length, count]")
        return False
    if kinds[0] == "trash":
        return True
    if item.get("material") not in gm.allowed_materials() or not gl._is_color(item.get("color")):
        errors.append(f"{where}: needs a color and a known material")
        return False
    if "litter" in item and not gm.num_list(item["litter"], 2):
        errors.append(f"{where}: litter must be [count, scale]")
        return False
    if item.get("form", "slab") not in ("slab", "disc", "puddle"):
        errors.append(f"{where}: form must be slab, disc or puddle")
        return False
    return True


def check_free(where: str, parts: list[dict], zones: list, errors: list[str]) -> None:
    for p in parts:
        lo, hi = above_ground(p)
        if hi[1] < (FLAT_TOP if p.get("solid") else TRASH_TOP) or lo[1] > OVERHEAD:
            continue  # puddles, tracks, slabs and trash, crane booms: nothing to bump into
        for (x0, x1), (z0, z1), name in zones:
            if hi[0] > x0 + 0.01 and lo[0] < x1 - 0.01 and hi[2] > z0 + 0.01 and lo[2] < z1 - 0.01:
                errors.append(f"{where}: {p['name']} stands in: {name} "
                              f"(x {lo[0]:.1f}..{hi[0]:.1f}, z {lo[2]:.1f}..{hi[2]:.1f})")


def check_inside(where: str, parts: list[dict], region: tuple, name: str, errors: list[str]) -> None:
    (x0, x1), (z0, z1) = region
    for p in parts:
        lo, hi = above_ground(p)
        if lo[0] < x0 or hi[0] > x1 or lo[2] < z0 or hi[2] > z1:
            errors.append(f"{where}: {p['name']} leaves {name} (x {lo[0]:.1f}..{hi[0]:.1f}, z {lo[2]:.1f}..{hi[2]:.1f})")


def check_places(props: dict, done: dict) -> list[str]:
    """Junk must not stand in the way, and there must not be too much of it."""
    errors: list[str] = []
    paints = done["paints"]
    for place in done["plot"]:
        check_free(place["where"], expand(props, paints, place), ALWAYS_FREE + garage_free(), errors)
    for place in done["wild"]:
        check_free(place["where"], expand(props, paints, place), ALWAYS_FREE, errors)
    for places in done["slots"]:
        for place in places:
            check_inside(place["where"], expand(props, paints, place), SLOT_REGION, "the line place", errors)
    for place in done["world"]:
        parts = expand(props, paints, place)
        for center in plot_centers():
            near = [{**p, "pos": [p["pos"][0] - center, *p["pos"][1:]]} for p in parts]
            check_free(place["where"], near, [*ALWAYS_FREE, RANGE_FREE], errors)
        for p in parts:
            lo, hi = above_ground(p)
            if hi[2] > ROAD[1] and lo[0] < ROAD[0] and hi[0] > -ROAD[0]:
                errors.append(f"{place['where']}: {p['name']} stands on the road (z up to {hi[2]:.1f})")
    for place in done["yard"]:
        parts = expand(props, paints, place)
        check_inside(place["where"], parts, YARD, "the junkyard", errors)
        check_free(place["where"], parts, YARD_FREE, errors)
    for name, count in part_counts(props, done).items():
        limit = BUDGET["slot" if name.startswith("slot") else name]
        if count > limit:
            errors.append(f"{name}: {count} parts, at most {limit}")
    return errors


def part_counts(props: dict, done: dict) -> dict[str, int]:
    def count(places: list[dict]) -> int:
        return sum(len(expand(props, done["paints"], place)) for place in places)

    return {name: count(done[name]) for name in GROUPS} | {f"slot {i + 1}": count(p) for i, p in enumerate(done["slots"])}


# ---------------------------------------------------------------- Lua output


def cframe_lua(pos: list, matrix: list) -> str:
    cframe = f"CFrame.new({', '.join(gm.num(round(x, 3) + 0.0) for x in pos)})"
    angles = [round(a, 1) + 0.0 for a in to_euler(matrix)]
    if any(angles):
        cframe += " * CFrame.Angles(" + ", ".join(f"math.rad({gm.num(a)})" if a else "0" for a in angles) + ")"
    return cframe


def part_lua(p: dict) -> str:
    fields = [
        f"name = {gl.lua_str(p['name'])}",
        gm.shape_lua(p["shape"]),
        f"size = {gm.vec(p['size'])}",
        f"cframe = {cframe_lua(p['pos'], p['m'])}",
        f"color = {gl.color_lua(p['color'])}",
        f"material = Enum.Material.{p['material']}",
    ]
    fields += [f"{key} = {gm.num(p[key])}" for key in ("paint", "reflect") if key in p]
    fields += [f"{key} = true" for key in ("solid", "fire", "smoke") if p.get(key)]
    if "sign" in p:
        s = p["sign"]
        fields.append(f"sign = {{ text = {gl.lua_str(s['text'])}, face = Enum.NormalId.{gl.FACES[s['face']]}, "
                      f"color = {gl.color_lua(s['color'])} }}")
    if "light" in p:
        light = p["light"]
        fields.append(f"light = {{ color = {gl.color_lua(light['color'])}, range = {gm.num(light['range'])}, "
                      f"brightness = {gm.num(light['brightness'])} }}")
    return "{ " + ", ".join(fields) + " }"


def place_lua(paints: dict, place: dict) -> str:
    if "part" in place:
        return f"{{ part = {part_lua(place['part'])} }}"
    fields = [f"prop = {gl.lua_str(place['prop'])}", f"cframe = {cframe_lua(place['at'], place['m'])}"]
    if place.get("scale", 1) != 1:
        fields.append(f"scale = {gm.num(place['scale'])}")
    if "paint" in place:
        fields.append(f"paint = {list(paints).index(place['paint']) + 1}")
    if place.get("far"):
        fields.append("far = true")
    if "text" in place:
        fields.append(f"text = {gl.lua_str(place['text'])}")
    return "{ " + ", ".join(fields) + " }"


def write_lua(props: dict, done: dict) -> None:
    used = {place["prop"] for places in [*(done[name] for name in GROUPS), *done["slots"]] for place in places if "prop" in place}
    out = [
        "-- GENERATED by tools/gen_junk.py from models/junk.json and models/junk_layout.json. Do not edit by hand.",
        "-- props: parts relative to the ground point of a prop. plot, wild and slots are plot-local (x of a slot is",
        "-- counted from the line axis), world and yard are world positions.",
        "return {",
        f"\tfarVolume = {gm.num(FAR_VOLUME)}, -- smaller details of a \"far\" prop are left out",
        "\tpaints = { " + ", ".join(gl.color_lua(c) for c in done["paints"].values()) + " },",
        "\tprops = {",
    ]
    for key, prop in props.items():
        if key in used:
            out.append(f"\t\t{key} = {{")
            out += [f"\t\t\t{part_lua({**p, 'm': gm._rot_matrix(p.get('rot', [0, 0, 0]))})}," for p in prop["parts"]]
            out.append("\t\t},")
    out.append("\t},")
    for name in GROUPS:
        out.append(f"\t{name} = {{")
        out += [f"\t\t{place_lua(done['paints'], place)}," for place in done[name]]
        out.append("\t},")
    out.append("\tslots = {")
    for places in done["slots"]:
        out.append("\t\t{")
        out += [f"\t\t\t{place_lua(done['paints'], place)}," for place in places]
        out.append("\t\t},")
    out += ["\t},", "}"]
    LUA_OUT.write_text("\n".join(out) + "\n", encoding="utf-8")
    print(f"Wrote {LUA_OUT}")
    if len(used) < len(props):
        print(f"Props without a place: {', '.join(key for key in props if key not in used)}")


# ---------------------------------------------------------------- preview


def write_html(props: dict, paints: dict) -> None:
    models, colors = {}, list(paints.values())
    for i, (key, prop) in enumerate(props.items()):
        painted = [{**p, "color": tint(colors[i % len(colors)], p["paint"])} if "paint" in p else p for p in prop["parts"]]
        parts, bounds = gl.center_and_bounds(painted)
        models[key] = {"title": prop["title"], "parts": parts, "bounds": bounds,
                       "meta": f"{key}, деталей: {len(parts)}, размер: {' x '.join(gm.num(round(b, 1)) for b in bounds)}"}
    html = gm.render_html(models, list(models), "Хлам для свалки вокруг завода",
                          "Тяни мышкой, чтобы покрутить. Цвет крашеных деталей на свалке бывает разный.", "340px", "260px", False, "")
    HTML_OUT.write_text(html, encoding="utf-8")
    print(f"Wrote {HTML_OUT}")


# ---------------------------------------------------------------- entry point


def load() -> tuple[dict, dict]:
    props = json.loads(PROPS.read_text(encoding="utf-8"))
    layout = json.loads(LAYOUT.read_text(encoding="utf-8"))
    props.pop("_comment", None)
    layout.pop("_comment", None)
    return props, layout


def prepare() -> tuple[dict, dict, list[str]]:
    """Loads and checks everything: (props, resolved layout, problems)."""
    props, layout = load()
    errors: list[str] = []
    for key, prop in props.items():
        check_prop(key, prop, errors)
    for name, items in [*((name, layout[name]) for name in GROUPS), *((f"slot {i + 1}", s) for i, s in enumerate(layout["slots"]))]:
        for i, item in enumerate(items):
            check_item(f"{name}[{i}]", item, props, layout, errors)
    if len(layout["slots"]) != len(config_numbers("LineX")):
        errors.append(f"slots: {len(layout['slots'])} sets, one per line place is needed")
    if errors:
        return props, {}, errors
    done = resolve(layout)
    return props, done, check_places(props, done)


def main() -> None:
    props, done, errors = prepare()
    if errors:
        print(f"{len(errors)} problem(s) in {PROPS.name} / {LAYOUT.name}:")
        for line in errors:
            print(f"  {line}")
        raise SystemExit(1)
    write_lua(props, done)
    write_html(props, done["paints"])
    print("Junk parts: " + ", ".join(f"{name} {count}" for name, count in part_counts(props, done).items()))


if __name__ == "__main__":
    sys.exit(main())
