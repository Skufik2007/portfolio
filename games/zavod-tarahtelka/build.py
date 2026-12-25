"""Builds ZavodTarahtelka.rbxlx from the Luau sources in src/.

Every folder directly in src/ is a Roblox service. Inside it, names follow Rojo:
  Name.server.lua -> Script, Name.client.lua -> LocalScript, Name.lua -> ModuleScript,
  a subfolder -> Folder (scripts inside it become its children).
Only services whose default properties do not matter are allowed: writing Workspace
or StarterPlayer without their properties broke character movement. The one exception is
Lighting, written with nothing but Technology = Future (scripts cannot set it).

Before building, tools/gen_models.py, tools/gen_economy.py, tools/gen_lines.py and tools/gen_junk.py regenerate
DropModelData.lua, EconomyData.lua, LineModelData.lua and JunkData.lua (the generators validate their data and stop the build on errors).
Run with --lint to generate and lint only: the place file is not written.
Run with --qa to also add tools/qa/QAAutoPlay.server.lua (ServerScriptService) and
tools/qa/QAClient.client.lua (ReplicatedFirst): a Studio-only automated playtest. Rebuild without --qa before handing the place to anyone.
"""
import json
import re
import subprocess
import sys
from pathlib import Path
from urllib.request import urlopen
from xml.sax.saxutils import escape

import tools.gen_economy as gen_economy
import tools.gen_junk as gen_junk
import tools.gen_lines as gen_lines
import tools.gen_models as gen_models

ROOT = Path(__file__).parent
SRC = ROOT / "src"
OUT = ROOT / "ZavodTarahtelka.rbxlx"
SELENE = ROOT / "tools" / "selene" / "selene.exe"
QA_SCRIPT = ROOT / "tools" / "qa" / "QAAutoPlay.server.lua"
QA_CLIENT = ROOT / "tools" / "qa" / "QAClient.client.lua"

SERVICES = ("ReplicatedStorage", "ServerScriptService", "ReplicatedFirst")
# Longer suffixes first: "X.server.lua" must not be read as a ModuleScript "X.server".
SCRIPT_SUFFIXES = (
    (".server.luau", "Script"),
    (".client.luau", "LocalScript"),
    (".server.lua", "Script"),
    (".client.lua", "LocalScript"),
    (".luau", "ModuleScript"),
    (".lua", "ModuleScript"),
)

_ref = 0


def ref() -> str:
    global _ref
    _ref += 1
    return f"RBX{_ref:08X}"


def name_prop(name: str) -> str:
    return f'<string name="Name">{escape(name)}</string>'


def script_item(cls: str, name: str, source_path: Path) -> str:
    source = source_path.read_text(encoding="utf-8")
    if "]]>" in source:
        raise ValueError(f"{source_path} contains ']]>' which breaks CDATA")
    return (
        f'<Item class="{cls}" referent="{ref()}"><Properties>'
        f"{name_prop(name)}"
        f'<ProtectedString name="Source"><![CDATA[{source}]]></ProtectedString>'
        f"</Properties></Item>"
    )


def container(cls: str, name: str, children: list[str]) -> str:
    return (
        f'<Item class="{cls}" referent="{ref()}"><Properties>{name_prop(name)}</Properties>'
        + "".join(children)
        + "</Item>"
    )


def script_kind(path: Path) -> tuple[str, str] | None:
    """Returns (class, instance name) for a script file, or None for other files."""
    for suffix, cls in SCRIPT_SUFFIXES:
        if path.name.endswith(suffix):
            return cls, path.name[: -len(suffix)]
    return None


def build_children(folder: Path) -> list[str]:
    items: list[str] = []
    names: dict[str, Path] = {}
    for child in sorted(folder.iterdir(), key=lambda p: p.name):
        if child.is_dir():
            name, item = child.name, None
        else:
            kind = script_kind(child)
            if kind is None:
                print(f"Skipped (not a script): {child.relative_to(ROOT)}")
                continue
            cls, name = kind
            if name == "init":
                raise ValueError(f"{child}: init scripts are not supported by build.py")
            item = script_item(cls, name, child)
        if name in names:
            raise ValueError(f"Two instances named '{name}' in {folder}: {names[name].name}, {child.name}")
        names[name] = child
        items.append(item if item is not None else container("Folder", name, build_children(child)))
    return items


def lint() -> None:
    """Runs selene (config: selene.toml, Roblox API: roblox.yml) over src/ when it is installed.

    selene exits with a non-zero code on any warning or error, and then the place is not built.
    """
    if not SELENE.exists():
        print(f"selene not found at {SELENE.relative_to(ROOT)}, lint skipped")
        return
    targets = ["src", str(QA_SCRIPT.parent.relative_to(ROOT))] if "--qa" in sys.argv[1:] else ["src"]
    result = subprocess.run([str(SELENE), "--display-style=quiet", *targets], cwd=ROOT)
    if result.returncode != 0:
        raise SystemExit("selene found problems in src/, the place was not built")


def check_pictures(text: str) -> None:
    """Warns about ids in StickerConfig.lua that are not images: the game shows an empty card for a decal id.

    Asks the public Roblox catalogue. Offline, or for an asset it does not describe, the check is skipped.
    """
    for number, line in enumerate(text.splitlines(), 1):
        match = re.search(r'\bimage = "?(?:rbxassetid://)?([1-9]\d*)', line)
        if not match:
            continue
        try:
            with urlopen(f"https://economy.roblox.com/v2/assets/{match[1]}/details", timeout=5) as response:
                kind = json.load(response).get("AssetTypeId")
        except (OSError, ValueError):
            continue
        if kind != 1:
            print(f"ВНИМАНИЕ: StickerConfig.lua, строка {number}: {match[1]} это номер не картинки (Image), "
                  "в игре будет пусто. Как узнать нужный номер: art/stickers/README.txt")


def main() -> None:
    gen_models.main()
    gen_economy.main()
    gen_lines.main()
    gen_junk.main()
    lint()
    if "--lint" in sys.argv[1:]:
        print("Lint only: the place was not written")
        return
    extra = sorted(p.name for p in SRC.iterdir() if p.name not in SERVICES)
    if extra:
        raise ValueError(f"src/ may only contain the services {SERVICES}, found: {extra}")
    qa = "--qa" in sys.argv[1:]
    items = []
    for svc in SERVICES:
        if not (SRC / svc).is_dir():
            continue
        children = build_children(SRC / svc)
        if qa and svc == "ServerScriptService":
            children.append(script_item("Script", "QAAutoPlay", QA_SCRIPT))
        if qa and svc == "ReplicatedFirst":
            children.append(script_item("LocalScript", "QAClient", QA_CLIENT))
        items.append(container(svc, svc, children))
    # Lighting.Technology cannot be set from a script, so the place file carries it (4 = Future).
    # Every other Lighting property is set at run time by World.setupLighting.
    items.append(
        f'<Item class="Lighting" referent="{ref()}"><Properties>{name_prop("Lighting")}'
        '<token name="Technology">4</token></Properties></Item>'
    )
    xml = (
        '<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" '
        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" '
        'xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">'
        + "".join(items)
        + "</roblox>"
    )
    check_pictures((SRC / "ReplicatedStorage" / "StickerConfig.lua").read_text(encoding="utf-8"))
    OUT.write_text(xml, encoding="utf-8")
    print(f"Wrote {OUT} ({OUT.stat().st_size} bytes)" + (" WITH the QA autoplay script" if qa else ""))


if __name__ == "__main__":
    main()
