"""Generates LineModelData.lua and preview/lines.html from models/lines/*.json.

One style file per drone (file name = drone id from data/economy.json). Format and validation rules:
the stage 3 design notes, sections 0.3 to 0.5. Run directly with --partial to skip
the "every drone has a style" requirement and check only the files that exist.
"""
import json
import re
import sys
from pathlib import Path

try:  # imported by build.py as part of the "tools" package
    from tools import gen_models as gm
except ImportError:  # run as "py tools/gen_lines.py": tools/ is sys.path[0]
    import gen_models as gm

ROOT = gm.ROOT
STYLES_DIR = ROOT / "models" / "lines"
CONFIG_LUA = ROOT / "src" / "ReplicatedStorage" / "TycoonConfig.lua"
LUA_OUT = ROOT / "src" / "ReplicatedStorage" / "LineModelData.lua"
HTML_OUT = ROOT / "preview" / "lines.html"

EPS = 1e-6
SIZE_RANGE = (0.05, 60)
FACES = {"+x": "Right", "-x": "Left", "+y": "Top", "-y": "Bottom", "+z": "Back", "-z": "Front"}
SIGN_MAX_CHARS = 40
LIGHTS_MAX = 2
SIGNS_MAX = 3

Box = tuple[tuple[float, float, float], tuple[float, float, float]]
# Allowed AABB region of each component, in the component's own axes: ((x0, x1), (y0, y1), (z0, z1)).
DROPPER_PARTS_MAX, ASSEMBLER_PARTS_MAX, DECOR_PARTS_MAX = 18, 32, 44
DROPPER_REGION = ((-3.3, 3.3), (0, 14), (-7.2, 3.6))
DROPPER_BELT_ZONE: Box = ((-3.3, 0, -3.6), (3.3, 6.9, 3.6))
ASSEMBLER_REGION = ((-3.1, 9), (0, 14), (-5.5, 5.5))
DECOR_REGION = ((3.5, 27), (0, 14), (-7.2, 5.5))
DECOR_BEHIND_BELT_Z = -3.6
DECOR_HIGH_Y = 9
COUNTER_REGION = ((-3.1, 9), (6, 15), (-5.5, 5.5))
LABEL_Y = (8, 15)
DROP_POINT_REGION = ((-0.5, 0.5), (5, 6.9), (-0.5, 0.5))
SHELF_TOP_Y = (2.0, 3.5)
SHELF_TOP_TOLERANCE = 0.3
COLUMN_HALF_X, COLUMN_HALF_Z, COLUMN_TOP, COLUMN_GAP = 1.95, 1.55, 14, 0.05


def lua_str(s: str) -> str:
    s = s.replace("\\", "\\\\").replace('"', '\\"').replace("\r", "\\r").replace("\n", "\\n")
    return f'"{s}"'


# ---------------------------------------------------------------- loading


def load_style_files(styles_dir: Path) -> tuple[dict[str, dict], list[str]]:
    """Reads every <id>.json in the folder. Returns (styles by id, load errors)."""
    styles: dict[str, dict] = {}
    errors: list[str] = []
    if not styles_dir.is_dir():
        return styles, errors
    for path in sorted(styles_dir.glob("*.json")):
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            errors.append(f"{path.name}: cannot read the file as JSON: {exc}")
            continue
        if not isinstance(raw, dict):
            errors.append(f"{path.name}: the top level must be an object")
            continue
        raw.pop("_comment", None)
        styles[path.stem] = raw
    return styles, errors


def read_constants() -> dict:
    """Reads the belt and line constants from TycoonConfig.lua."""
    text = CONFIG_LUA.read_text(encoding="utf-8")

    def scalar(name: str) -> float:
        m = re.search(rf"Config\.{name}\s*=\s*(-?\d+(?:\.\d+)?)", text)
        if not m:
            raise SystemExit(f"{CONFIG_LUA.name}: cannot find 'Config.{name} = <number>'")
        return float(m.group(1))

    m = re.search(r"Config\.DropperX\s*=\s*\{([^}]*)\}", text)
    if not m:
        raise SystemExit(f"{CONFIG_LUA.name}: cannot find 'Config.DropperX = {{ ... }}'")
    try:
        dropper_x = [float(x) for x in m.group(1).split(",") if x.strip()]
    except ValueError:
        raise SystemExit(f"{CONFIG_LUA.name}: Config.DropperX must be a list of numbers") from None
    return {
        "dropperX": dropper_x,
        "assemblerX": scalar("AssemblerX"),
        "startX": scalar("ConveyorStartX"),
        "endX": scalar("ConveyorEndX"),
        "topY": scalar("ConveyorTopY"),
    }


# ---------------------------------------------------------------- validation


def _in_region(box: Box, region: tuple) -> bool:
    return all(box[0][i] >= region[i][0] - EPS and box[1][i] <= region[i][1] + EPS for i in range(3))


def _point_in(v: list, region: tuple) -> bool:
    return all(region[i][0] - EPS <= v[i] <= region[i][1] + EPS for i in range(3))


def _is_color(v) -> bool:
    return (isinstance(v, list) and len(v) == 3
            and all(isinstance(c, int) and not isinstance(c, bool) and 0 <= c <= 255 for c in v))


def check_look(where: str, obj, errors: list[str]) -> None:
    """belt / rail: color and material."""
    if not isinstance(obj, dict):
        errors.append(f"{where}: must be an object with color and material")
        return
    if not _is_color(obj.get("color")):
        errors.append(f"{where}: color must be 3 integers 0..255")
    if obj.get("material") not in gm.allowed_materials():
        errors.append(f"{where}: unknown material {obj.get('material')!r}")


def check_style_part(where: str, part, kind: str, materials: set[str], errors: list[str]) -> bool:
    """One part of a style: shared checks plus size range, Ball, transparency, role, sign, light.

    Returns True when the part is sound enough to compute its bounding box.
    """
    if not gm.check_common_part(part, where, materials, errors):
        return False
    label = f"{where}: {part['name']}"
    lo, hi = SIZE_RANGE
    if any(not lo <= x <= hi for x in part["size"]):
        errors.append(f"{label}: every size value must be {lo}..{hi}")
    if part["shape"] == "Ball" and len(set(part["size"])) != 1:
        errors.append(f"{label}: Ball needs three equal size values")
    if "transparency" in part:
        t = part["transparency"]
        if not gm.is_num(t) or not 0 <= t <= 0.9:
            errors.append(f"{label}: transparency must be a number 0..0.9")
    if "role" in part and not (part["role"] == "shelf" and kind == "assembler"):
        errors.append(f"{label}: role 'shelf' is allowed only in the assembler")
    if "sign" in part:
        check_sign(label, part["sign"], errors)
    if "light" in part:
        check_light(label, part["light"], kind, errors)
    return True


def check_sign(label: str, sign, errors: list[str]) -> None:
    if not isinstance(sign, dict):
        errors.append(f"{label}: sign must be an object")
        return
    text = sign.get("text")
    if not isinstance(text, str) or not text or len(text) > SIGN_MAX_CHARS:
        errors.append(f"{label}: sign.text must be a string of 1..{SIGN_MAX_CHARS} characters")
    if sign.get("face") not in FACES:
        errors.append(f"{label}: sign.face must be one of {list(FACES)}")
    if not _is_color(sign.get("color")):
        errors.append(f"{label}: sign.color must be 3 integers 0..255")


def check_light(label: str, light, kind: str, errors: list[str]) -> None:
    if kind == "dropper":
        errors.append(f"{label}: light is not allowed in the dropper")
    if not isinstance(light, dict):
        errors.append(f"{label}: light must be an object")
        return
    if not _is_color(light.get("color")):
        errors.append(f"{label}: light.color must be 3 integers 0..255")
    for key in ("range", "brightness"):
        if not gm.is_num(light.get(key)) or light[key] <= 0:
            errors.append(f"{label}: light.{key} must be a positive number")


def check_vec(where: str, name: str, v, errors: list[str]) -> bool:
    if not gm.num_list(v):
        errors.append(f"{where}: {name} must be 3 numbers")
        return False
    return True


def sound_parts(where: str, comp, kind: str, limit: int, errors: list[str]) -> list[dict]:
    """Validates the parts list of a component, returns the parts that have a usable bounding box."""
    if not isinstance(comp, dict):
        errors.append(f"{where}: must be an object")
        return []
    parts = comp.get("parts")
    if not isinstance(parts, list):
        errors.append(f"{where}: parts must be a list")
        return []
    if len(parts) > limit:
        errors.append(f"{where}: {len(parts)} parts, at most {limit}")
    materials = gm.allowed_materials()
    return [p for p in parts if check_style_part(where, p, kind, materials, errors)]


def check_dropper(where: str, comp, errors: list[str]) -> list[dict]:
    parts = sound_parts(where, comp, "dropper", DROPPER_PARTS_MAX, errors)
    if not isinstance(comp, dict):
        return []
    drop, label = comp.get("dropPoint"), comp.get("label")
    if check_vec(where, "dropPoint", drop, errors) and not _point_in(drop, DROP_POINT_REGION):
        errors.append(f"{where}: dropPoint {drop} must have x, z in [-0.5, 0.5] and y in [5, 6.9]")
    if check_vec(where, "label", label, errors) and not LABEL_Y[0] <= label[1] <= LABEL_Y[1]:
        errors.append(f"{where}: label y must be in {list(LABEL_Y)}")
    for part in parts:
        box = gm.part_aabb(part)
        if not _in_region(box, DROPPER_REGION):
            errors.append(f"{where}: {part['name']}: outside the dropper area x[-3.3,3.3] y[0,14] z[-7.2,3.6]")
        if gm.boxes_overlap(box, DROPPER_BELT_ZONE):
            errors.append(f"{where}: {part['name']}: intersects the belt zone x[-3.3,3.3] y[0,6.9] z[-3.6,3.6]")
    return parts


def check_assembler(where: str, comp, errors: list[str]) -> list[dict]:
    parts = sound_parts(where, comp, "assembler", ASSEMBLER_PARTS_MAX, errors)
    if not isinstance(comp, dict):
        return []
    for part in parts:
        if not _in_region(gm.part_aabb(part), ASSEMBLER_REGION):
            errors.append(f"{where}: {part['name']}: outside the assembler area x[-3.1,9] y[0,14] z[-5.5,5.5]")
    counter = comp.get("counter")
    if check_vec(where, "counter", counter, errors) and not _point_in(counter, COUNTER_REGION):
        errors.append(f"{where}: counter {counter} must be in x[-3.1,9] y[6,15] z[-5.5,5.5]")
    shelves = [p for p in parts if p.get("role") == "shelf"]
    if len(shelves) != 1:
        errors.append(f"{where}: exactly one part with role 'shelf' is needed, found {len(shelves)}")
        return parts
    top = comp.get("shelfTop")
    if check_vec(where, "shelfTop", top, errors):
        check_shelf_top(where, top, shelves[0], parts, errors)
    return parts


def check_shelf_top(where: str, top: list, shelf: dict, parts: list[dict], errors: list[str]) -> None:
    sb = gm.part_aabb(shelf)
    if not SHELF_TOP_Y[0] <= top[1] <= SHELF_TOP_Y[1]:
        errors.append(f"{where}: shelfTop y must be in {list(SHELF_TOP_Y)}")
    if abs(top[1] - sb[1][1]) > SHELF_TOP_TOLERANCE + EPS:
        errors.append(f"{where}: shelfTop y {top[1]} is more than {SHELF_TOP_TOLERANCE} from the shelf top {sb[1][1]:g}")
    if not (sb[0][0] - EPS <= top[0] <= sb[1][0] + EPS and sb[0][2] - EPS <= top[2] <= sb[1][2] + EPS):
        errors.append(f"{where}: shelfTop x, z must be inside the shelf")
    # The drone stands on the shelf and flies up from it: the column above must stay empty.
    column: Box = ((top[0] - COLUMN_HALF_X, top[1] + COLUMN_GAP, top[2] - COLUMN_HALF_Z),
                   (top[0] + COLUMN_HALF_X, COLUMN_TOP, top[2] + COLUMN_HALF_Z))
    for part in parts:
        if gm.boxes_overlap(gm.part_aabb(part), column):
            errors.append(f"{where}: {part['name']}: blocks the free column above the shelf")


def check_decor(where: str, comp, errors: list[str]) -> list[dict]:
    parts = sound_parts(where, comp, "decor", DECOR_PARTS_MAX, errors)
    for part in parts:
        box = gm.part_aabb(part)
        if not _in_region(box, DECOR_REGION):
            errors.append(f"{where}: {part['name']}: outside the decor area x[3.5,27] y[0,14] z[-7.2,5.5]")
        elif not (box[1][2] <= DECOR_BEHIND_BELT_Z + EPS or box[0][1] >= DECOR_HIGH_Y - EPS):
            errors.append(f"{where}: {part['name']}: must be behind the belt (z <= -3.6) or high (y >= 9)")
    return parts


def validate_style(name: str, style: dict) -> list[str]:
    """Returns the problems of one style ('<name>.json: component: part: what is wrong')."""
    errors: list[str] = []
    file = f"{name}.json"
    if not isinstance(style.get("title"), str):
        errors.append(f"{file}: title must be a string")
    check_look(f"{file}: belt", style.get("belt"), errors)
    check_look(f"{file}: rail", style.get("rail"), errors)
    parts = (
        check_dropper(f"{file}: dropper", style.get("dropper"), errors)
        + check_assembler(f"{file}: assembler", style.get("assembler"), errors)
        + check_decor(f"{file}: decor", style.get("decor"), errors)
    )
    if sum(1 for p in parts if "light" in p) > LIGHTS_MAX:
        errors.append(f"{file}: more than {LIGHTS_MAX} lights in the style")
    if sum(1 for p in parts if "sign" in p) > SIGNS_MAX:
        errors.append(f"{file}: more than {SIGNS_MAX} signs in the style")
    return errors


def validate_style_file(path: Path) -> list[str]:
    """Validates one style file (used for tests on copies outside models/lines/)."""
    styles, errors = load_style_files(path.parent)
    if path.stem in styles:
        errors = [e for e in errors if e.startswith(path.name)]
        errors += validate_style(path.stem, styles[path.stem])
    return errors


def validate_all(styles: dict[str, dict], drone_ids: list[str], partial: bool) -> list[str]:
    errors: list[str] = []
    if not partial:
        for drone in drone_ids:
            if drone not in styles:
                errors.append(f"{drone}.json: the drone has no line style")
        for name in styles:
            if name not in drone_ids:
                errors.append(f"{name}.json: no drone with this id in economy.json")
    for name, style in styles.items():
        errors += validate_style(name, style)
    return errors


# ---------------------------------------------------------------- Lua output


def part_lua(p: dict) -> str:
    pos = ", ".join(gm.num(x) for x in p["pos"])
    rx, ry, rz = p.get("rot", [0, 0, 0])
    cframe = f"CFrame.new({pos})"
    if rx or ry or rz:
        cframe += f" * CFrame.Angles(math.rad({gm.num(rx)}), math.rad({gm.num(ry)}), math.rad({gm.num(rz)}))"
    fields = [
        f"name = {lua_str(p['name'])}",
        gm.shape_lua(p["shape"]),
        f"size = {gm.vec(p['size'])}",
        f"cframe = {cframe}",
        f"color = {color_lua(p['color'])}",
        f"material = Enum.Material.{p['material']}",
    ]
    if "transparency" in p:
        fields.append(f"transparency = {gm.num(p['transparency'])}")
    if "role" in p:
        fields.append(f"role = {lua_str(p['role'])}")
    if "sign" in p:
        s = p["sign"]
        fields.append(
            f"sign = {{ text = {lua_str(s['text'])}, face = Enum.NormalId.{FACES[s['face']]}, "
            f"color = {color_lua(s['color'])} }}"
        )
    if "light" in p:
        light = p["light"]
        fields.append(
            f"light = {{ color = {color_lua(light['color'])}, range = {gm.num(light['range'])}, "
            f"brightness = {gm.num(light['brightness'])} }}"
        )
    return "{ " + ", ".join(fields) + " }"


def color_lua(c: list) -> str:
    return f"Color3.fromRGB({c[0]}, {c[1]}, {c[2]})"


def look_lua(look: dict) -> str:
    return f"{{ color = {color_lua(look['color'])}, material = Enum.Material.{look['material']} }}"


def parts_lua(parts: list, indent: str) -> list[str]:
    return [f"{indent}\t{part_lua(p)}," for p in parts]


def style_lua(key: str, s: dict) -> list[str]:
    d, a = s["dropper"], s["assembler"]
    out = [
        f"\t{key} = {{",
        f"\t\ttitle = {lua_str(s['title'])},",
        f"\t\tbelt = {look_lua(s['belt'])},",
        f"\t\trail = {look_lua(s['rail'])},",
        "\t\tdropper = {",
        f"\t\t\tdropPoint = {gm.vec(d['dropPoint'])},",
        f"\t\t\tlabel = {gm.vec(d['label'])},",
        "\t\t\tparts = {",
        *parts_lua(d["parts"], "\t\t\t"),
        "\t\t\t},",
        "\t\t},",
        "\t\tassembler = {",
        f"\t\t\tshelfTop = {gm.vec(a['shelfTop'])},",
        f"\t\t\tcounter = {gm.vec(a['counter'])},",
        "\t\t\tparts = {",
        *parts_lua(a["parts"], "\t\t\t"),
        "\t\t\t},",
        "\t\t},",
        "\t\tdecor = {",
        "\t\t\tparts = {",
        *parts_lua(s["decor"]["parts"], "\t\t\t"),
        "\t\t\t},",
        "\t\t},",
        "\t},",
    ]
    return out


def write_lua(styles: dict[str, dict], order: list[str], lua_out: Path) -> None:
    out = [
        "-- GENERATED by tools/gen_lines.py from models/lines/*.json. Do not edit by hand.",
        "-- Line styles: part positions are relative to the component origin (see the plan, section 0.3).",
    ]
    if order:
        out.append("return {")
        for key in order:
            out += style_lua(key, styles[key])
        out.append("}")
    else:
        out.append("return {}")
    lua_out.write_text("\n".join(out) + "\n", encoding="utf-8")
    print(f"Wrote {lua_out}")


# ---------------------------------------------------------------- preview


def shifted(part: dict, offset: tuple[float, float, float]) -> dict:
    """A preview copy of a part: opaque, without step, moved by offset."""
    q = {k: part[k] for k in ("name", "shape", "size", "color", "material")}
    if "rot" in part:
        q["rot"] = part["rot"]
    q["pos"] = [part["pos"][i] + offset[i] for i in range(3)]
    return q


def simple(name: str, size: list, pos: list, look: dict) -> dict:
    return {"name": name, "shape": "Block", "size": size, "pos": pos,
            "color": look["color"], "material": look["material"]}


def drone_parts(drone: dict | None, at: list) -> list[dict]:
    """The assembled drone, its hitbox center at `at`."""
    if not drone:
        return []
    return [shifted(p, tuple(at)) for p in drone["parts"]]


def belt_slab(style: dict, c: dict, x0: float, x1: float) -> list[dict]:
    return [simple("Belt", [x1 - x0, 1, 6], [(x0 + x1) / 2, c["topY"] - 0.5, 0], style["belt"])]


def line_card(style: dict, c: dict, drops: dict, drone_id: str) -> list[dict]:
    parts = belt_slab(style, c, c["startX"], c["endX"])
    length, mid = c["endX"] - c["startX"], (c["startX"] + c["endX"]) / 2
    for z in (-3.25, 3.25):
        parts.append(simple("Rail", [length, 2.2, 0.5], [mid, c["topY"] + 0.6, z], style["rail"]))
    for x in c["dropperX"]:
        parts += [shifted(p, (x, 0, 0)) for p in style["dropper"]["parts"]]
    ax = c["assemblerX"]
    parts += [shifted(p, (ax, 0, 0)) for p in style["assembler"]["parts"]]
    parts += style["decor"]["parts"]
    drone = drops.get(drone_id)
    if drone:
        top = style["assembler"]["shelfTop"]
        parts += drone_parts(drone, [ax + top[0], top[1] + drone["hitbox"][1] / 2, top[2]])
    for x, bid in zip((-18, -11, -4, 5, 12, 19, 26), (drone or {}).get("beltParts", [])):
        item = drops.get(bid)
        if item:
            parts += [shifted(p, (x, c["topY"] + item["hitbox"][1] / 2, 0)) for p in item["parts"]]
    return parts


def dropper_card(style: dict, c: dict, drops: dict, drone_id: str) -> list[dict]:
    parts = belt_slab(style, c, -3.5, 3.5) + list(style["dropper"]["parts"])
    belt = (drops.get(drone_id) or {}).get("beltParts") or []
    item = drops.get(belt[0]) if belt else None
    if item:
        parts += [shifted(p, tuple(style["dropper"]["dropPoint"])) for p in item["parts"]]
    return parts


def assembler_card(style: dict, c: dict, drops: dict, drone_id: str) -> list[dict]:
    parts = belt_slab(style, c, -7, -3) + list(style["assembler"]["parts"])
    drone = drops.get(drone_id)
    if drone:
        top = style["assembler"]["shelfTop"]
        parts += drone_parts(drone, [top[0], top[1] + drone["hitbox"][1] / 2, top[2]])
    return parts


def center_and_bounds(parts: list[dict]) -> tuple[list[dict], list[float]]:
    """Moves the parts so the center of their bounding box is the origin. Returns (parts, box size)."""
    boxes = [gm.part_aabb(p) for p in parts]
    lo = [min(b[0][i] for b in boxes) for i in range(3)]
    hi = [max(b[1][i] for b in boxes) for i in range(3)]
    mid = [(lo[i] + hi[i]) / 2 for i in range(3)]
    moved = [shifted(p, (-mid[0], -mid[1], -mid[2])) for p in parts]
    return moved, [round(hi[i] - lo[i], 3) for i in range(3)]


def style_meta(style: dict) -> str:
    comps = [style["dropper"], style["assembler"], style["decor"]]
    parts = [p for comp in comps for p in comp["parts"]]
    texts = [p["sign"]["text"].replace("\n", " ") for p in parts if "sign" in p]
    return f"{len(parts)} деталей стиля" + (": " + "; ".join(texts) if texts else "")


def preview_models(styles: dict[str, dict], order: list[str], c: dict, drops: dict) -> tuple[dict, list[str]]:
    models: dict[str, dict] = {}
    keys: list[str] = []
    builders = (("line", "линия", line_card), ("dropper", "дроппер", dropper_card),
                ("assembler", "сборщик", assembler_card))
    for sid in order:
        style = styles[sid]
        for suffix, word, build in builders:
            parts, bounds = center_and_bounds(build(style, c, drops, sid))
            key = f"{sid}:{suffix}"
            models[key] = {"title": f"{style['title']} · {word}", "parts": parts, "bounds": bounds,
                           "meta": style_meta(style)}
            keys.append(key)
    return models, keys


LINES_TITLE = "Линии завода «Тарахтелка»"
LINES_HINT = "Тяни мышкой, чтобы покрутить. Прозрачные детали тут непрозрачные, надписи перечислены под карточкой."


def write_html(styles: dict[str, dict], order: list[str], drops: dict, html_out: Path) -> None:
    models, keys = preview_models(styles, order, read_constants(), drops)
    html = gm.render_html(models, keys, LINES_TITLE, LINES_HINT, "560px", "380px", False, "")
    html_out.parent.mkdir(exist_ok=True)
    html_out.write_text(html, encoding="utf-8")
    print(f"Wrote {html_out}")


def load_drops() -> dict:
    """Drone and belt part models for the preview; an unreadable drops.json just means no drones in it."""
    try:
        return gm.load()
    except (OSError, ValueError):
        return {}


def main(partial: bool = False, styles_dir: Path = STYLES_DIR, lua_out: Path = LUA_OUT,
         html_out: Path = HTML_OUT) -> None:
    styles, errors = load_style_files(styles_dir)
    drone_ids = gm.load_drone_ids()
    errors += validate_all(styles, drone_ids, partial)
    if errors:
        print(f"{len(errors)} problem(s) in {styles_dir.name}/:")
        for line in errors:
            print(f"  {line}")
        raise SystemExit(1)
    order = [d for d in drone_ids if d in styles]
    write_lua(styles, order, lua_out)
    write_html(styles, order, load_drops(), html_out)


if __name__ == "__main__":
    main("--partial" in sys.argv[1:])
