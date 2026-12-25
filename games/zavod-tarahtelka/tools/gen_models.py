"""Generates DropModelData.lua and preview/models.html from models/drops.json.

Also validates the models (rules: the stage 3 design notes, sections 0.2 and 0.4).
Run directly with --partial to skip the "every drone has ..." requirements. render_html() is the shared
preview page template (tools/gen_lines.py uses it too).
"""
import functools
import itertools
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPEC = ROOT / "models" / "drops.json"
ECONOMY = ROOT / "data" / "economy.json"
ROBLOX_STD = ROOT / "roblox.yml"
LUA_OUT = ROOT / "src" / "ReplicatedStorage" / "DropModelData.lua"
HTML_OUT = ROOT / "preview" / "models.html"

# Oval is an ellipsoid of the given size (a Block with a sphere mesh). Wedge is Roblox's wedge: full height at
# local +Z, zero height at local -Z.
SHAPES = ("Block", "Cylinder", "Ball", "Oval", "Wedge")
# Enum.Material members that are not usable materials (functions, removed or unsuitable values).
MATERIAL_SKIP = {"FromName", "FromValue", "GetEnumItems", "Air", "Water", "Aluminum"}
DRONE_MAX_HITBOX = (3.9, 1.6, 3.1)
DRONE_MAX_PARTS = 32
BELT_PART_MAX_PARTS = 8
BELT_PART_SIDE = (0.4, 3.0)
BELT_PART_MAX_HEIGHT = 1.2
BELT_PART_BOTTOM_TOLERANCE = 0.1
STEPS = 5

Vec = tuple[float, float, float]


@functools.cache
def allowed_materials() -> frozenset[str]:
    """Enum.Material names from roblox.yml that parts may use."""
    pattern = re.compile(r"^\s*Enum\.Material\.([A-Za-z]+):\s*$")
    names: set[str] = set()
    for line in ROBLOX_STD.read_text(encoding="utf-8").splitlines():
        m = pattern.match(line)
        if m and m.group(1) not in MATERIAL_SKIP:
            names.add(m.group(1))
    return frozenset(names)


def _rot_matrix(rot: list) -> list[list[float]]:
    """R = Rx * Ry * Rz (degrees), the same as CFrame.Angles(rx, ry, rz)."""
    rx, ry, rz = (math.radians(a) for a in rot)
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    mx = [[1, 0, 0], [0, cx, -sx], [0, sx, cx]]
    my = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]
    mz = [[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]]

    def mul(a: list[list[float]], b: list[list[float]]) -> list[list[float]]:
        return [[sum(a[i][k] * b[k][j] for k in range(3)) for j in range(3)] for i in range(3)]

    return mul(mul(mx, my), mz)


def part_aabb(part: dict) -> tuple[Vec, Vec]:
    """World-aligned bounding box (min, max) of a part: rotated 8 corners shifted by pos."""
    sx, sy, sz = part["size"]
    shape = part["shape"]
    if shape == "Cylinder":
        r = min(sy, sz) / 2
        half = (sx / 2, r, r)
    elif shape == "Ball":
        r = min(sx, sy, sz) / 2
        half = (r, r, r)
    else:
        half = (sx / 2, sy / 2, sz / 2)
    m = _rot_matrix(part.get("rot", [0, 0, 0]))
    px, py, pz = part["pos"]
    if shape == "Oval":
        ext = [math.sqrt(sum((m[i][j] * half[j]) ** 2 for j in range(3))) for i in range(3)]
        return (px - ext[0], py - ext[1], pz - ext[2]), (px + ext[0], py + ext[1], pz + ext[2])
    lo = [math.inf] * 3
    hi = [-math.inf] * 3
    for signs in itertools.product((-1, 1), repeat=3):
        corner = [signs[i] * half[i] for i in range(3)]
        world = [sum(m[i][j] * corner[j] for j in range(3)) + (px, py, pz)[i] for i in range(3)]
        for i in range(3):
            lo[i] = min(lo[i], world[i])
            hi[i] = max(hi[i], world[i])
    return (lo[0], lo[1], lo[2]), (hi[0], hi[1], hi[2])


def boxes_overlap(a: tuple[Vec, Vec], b: tuple[Vec, Vec]) -> bool:
    """Strict overlap with a 0.01 margin on every axis."""
    return all(a[1][i] > b[0][i] + 0.01 and a[0][i] < b[1][i] - 0.01 for i in range(3))


def is_num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def num_list(v, n: int = 3) -> bool:
    return isinstance(v, list) and len(v) == n and all(is_num(x) for x in v)


def check_common_part(part, where: str, materials: frozenset[str] | set[str], errors: list[str]) -> bool:
    """Checks the fields every part has. Returns False when the part is too broken for further checks."""
    if not isinstance(part, dict):
        errors.append(f"{where}: part is not an object")
        return False
    where = f"{where}: {part.get('name', '?')}"
    ok = True
    if not isinstance(part.get("name"), str) or not part.get("name"):
        errors.append(f"{where}: name must be a non-empty string")
    if part.get("shape") not in SHAPES:
        errors.append(f"{where}: shape must be one of {SHAPES}, got {part.get('shape')!r}")
        ok = False
    if not num_list(part.get("size")) or not all(x > 0 for x in part["size"]):
        errors.append(f"{where}: size must be 3 positive numbers")
        ok = False
    if not num_list(part.get("pos")):
        errors.append(f"{where}: pos must be 3 numbers")
        ok = False
    if "rot" in part and not num_list(part["rot"]):
        errors.append(f"{where}: rot must be 3 numbers")
        ok = False
    color = part.get("color")
    if not (isinstance(color, list) and len(color) == 3
            and all(isinstance(c, int) and not isinstance(c, bool) and 0 <= c <= 255 for c in color)):
        errors.append(f"{where}: color must be 3 integers 0..255")
    if part.get("material") not in materials:
        errors.append(f"{where}: unknown material {part.get('material')!r}")
    return ok


def check_model(key: str, model, materials: frozenset[str] | set[str], errors: list[str]) -> bool:
    """Common model checks (title, hitbox, parts). Returns False when the model is unusable."""
    if not isinstance(model, dict):
        errors.append(f"{key}: model is not an object")
        return False
    ok = True
    if not isinstance(model.get("title"), str):
        errors.append(f"{key}: title must be a string")
    hitbox = model.get("hitbox")
    if not num_list(hitbox) or not all(x > 0 for x in hitbox):
        errors.append(f"{key}: hitbox must be 3 positive numbers")
        ok = False
    parts = model.get("parts")
    if not isinstance(parts, list) or not parts:
        errors.append(f"{key}: parts must be a non-empty list")
        return False
    for part in parts:
        if not check_common_part(part, key, materials, errors):
            ok = False
    return ok


def check_drone(key: str, model: dict, models: dict, drone_ids: set[str], errors: list[str]) -> None:
    """Drone rules (section 0.2): steps 1..5, hitbox and part limits, beltParts."""
    hitbox, parts = model["hitbox"], model["parts"]
    if any(h > m + 1e-9 for h, m in zip(hitbox, DRONE_MAX_HITBOX)):
        errors.append(f"{key}: hitbox {hitbox} is larger than {list(DRONE_MAX_HITBOX)}")
    if len(parts) > DRONE_MAX_PARTS:
        errors.append(f"{key}: {len(parts)} parts, at most {DRONE_MAX_PARTS}")
    used = set()
    for part in parts:
        step = part.get("step") if isinstance(part, dict) else None
        if isinstance(step, int) and not isinstance(step, bool) and 1 <= step <= STEPS:
            used.add(step)
        else:
            name = part.get("name", "?") if isinstance(part, dict) else "?"
            errors.append(f"{key}: {name}: step must be an integer 1..{STEPS}, got {step!r}")
    for step in range(1, STEPS + 1):
        if step not in used:
            errors.append(f"{key}: no part on assembly step {step}")
    belt = model.get("beltParts")
    if not isinstance(belt, list) or not belt:
        errors.append(f"{key}: beltParts must be a non-empty list")
        return
    for bid in belt:
        if bid not in models:
            errors.append(f"{key}: beltParts: model {bid!r} does not exist")
        elif bid in drone_ids:
            errors.append(f"{key}: beltParts: {bid!r} is a drone, not a belt part")


def check_belt_part(key: str, model: dict, errors: list[str]) -> None:
    """Belt part rules (section 0.2): side and height limits, no step, parts do not sink below the hitbox."""
    hitbox, parts = model["hitbox"], model["parts"]
    lo, hi = BELT_PART_SIDE
    if any(not lo <= h <= hi for h in hitbox):
        errors.append(f"{key}: every hitbox side must be {lo}..{hi}, got {hitbox}")
    if hitbox[1] > BELT_PART_MAX_HEIGHT:
        errors.append(f"{key}: hitbox height {hitbox[1]} is more than {BELT_PART_MAX_HEIGHT}")
    if len(parts) > BELT_PART_MAX_PARTS:
        errors.append(f"{key}: {len(parts)} parts, at most {BELT_PART_MAX_PARTS}")
    floor = -hitbox[1] / 2 - BELT_PART_BOTTOM_TOLERANCE
    for part in parts:
        if not isinstance(part, dict) or not num_list(part.get("size")) or not num_list(part.get("pos")) \
                or part.get("shape") not in SHAPES:
            continue  # already reported by the common checks
        if "step" in part:
            errors.append(f"{key}: {part.get('name', '?')}: belt parts must not have step")
        bottom = part_aabb(part)[0][1]
        if bottom < floor:
            errors.append(
                f"{key}: {part.get('name', '?')}: bottom {bottom:g} is lower than the hitbox bottom "
                f"{-hitbox[1] / 2:g} by more than {BELT_PART_BOTTOM_TOLERANCE}"
            )


def load_drone_ids() -> list[str]:
    economy = json.loads(ECONOMY.read_text(encoding="utf-8"))
    return [d["id"] for d in economy["drones"]]


def validate(data: dict, partial: bool) -> list[str]:
    """Returns the list of problems found in the models ('model: part: what is wrong')."""
    errors: list[str] = []
    materials = allowed_materials()
    drone_ids = load_drone_ids()
    usable = {key for key, model in data.items() if check_model(key, model, materials, errors)}
    drones: set[str] = set(drone_ids) & usable
    if partial:
        # Only models with a beltParts key are held to the drone rules.
        drones = {d for d in drones if "beltParts" in data[d]}
    else:
        for drone in drone_ids:
            if drone not in data:
                errors.append(f"{drone}: drone has no model in drops.json")
    for key in data:
        if key in drones:
            check_drone(key, data[key], data, set(drone_ids), errors)
    belt_ids = {
        bid
        for d in drones
        for bid in (data[d].get("beltParts") if isinstance(data[d].get("beltParts"), list) else [])
        if isinstance(bid, str)
    }
    for bid in sorted(belt_ids):
        if bid in usable and bid not in drone_ids:
            check_belt_part(bid, data[bid], errors)
    return errors


def num(v: float) -> str:
    return f"{v:g}"


def vec(v: list) -> str:
    return f"Vector3.new({', '.join(num(x) for x in v)})"


def shape_lua(shape: str) -> str:
    """The shape fields of a generated part: an Oval is a Block that the builders give a sphere mesh."""
    return "shape = Enum.PartType.Block, oval = true" if shape == "Oval" else f"shape = Enum.PartType.{shape}"


def lua_str(s: str) -> str:
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'


def load() -> dict:
    data = json.loads(SPEC.read_text(encoding="utf-8"))
    data.pop("_comment", None)
    return data


def write_lua(data: dict) -> None:
    out = [
        "-- GENERATED by tools/gen_models.py from models/drops.json. Do not edit by hand.",
        "-- Each model: hitbox size (the physical part) and decorative parts relative to the hitbox center.",
        "",
        "return {",
    ]
    for key, m in data.items():
        out.append(f"\t{key} = {{")
        out.append(f"\t\ttitle = {lua_str(m['title'])},")
        out.append(f"\t\thitbox = {vec(m['hitbox'])},")
        if m.get("beltParts"):
            out.append("\t\tbeltParts = { " + ", ".join(lua_str(b) for b in m["beltParts"]) + " },")
        out.append("\t\tparts = {")
        for p in m["parts"]:
            pos = ", ".join(num(x) for x in p["pos"])
            rx, ry, rz = p.get("rot", [0, 0, 0])
            cf = f"CFrame.new({pos})"
            if rx or ry or rz:
                cf += f" * CFrame.Angles(math.rad({num(rx)}), math.rad({num(ry)}), math.rad({num(rz)}))"
            r, g, b = p["color"]
            step = f", step = {p['step']}" if "step" in p else ""
            out.append(
                f'\t\t\t{{ name = "{p["name"]}", {shape_lua(p["shape"])}, size = {vec(p["size"])}, '
                f"cframe = {cf}, color = Color3.fromRGB({r}, {g}, {b}), material = Enum.Material.{p['material']}{step} }},"
            )
        out.append("\t\t},")
        out.append("\t},")
    out.append("}")
    LUA_OUT.write_text("\n".join(out) + "\n", encoding="utf-8")
    print(f"Wrote {LUA_OUT}")


HTML_TEMPLATE = r"""<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><title>__TITLE__</title>
<style>
body{margin:0;background:#1b1d21;color:#eee;font-family:Segoe UI,Arial,sans-serif}
h1{font-size:20px;margin:16px 20px 4px}
p.hint{margin:0 20px 12px;color:#9aa;font-size:13px}
#grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(__CARD_MIN__,1fr));gap:14px;padding:0 20px 20px}
.card{background:#262a30;border-radius:10px;padding:8px;text-align:center}
.card canvas{width:100%;height:__CANVAS_H__;cursor:grab;display:block;border-radius:8px;background:radial-gradient(#3a4048,#23272d)}
.card .name{font-weight:600;margin:6px 0 2px}
.card .meta{font-size:12px;color:#9aa}
.card .steps{margin:6px 0 0}
.card .steps button{margin:0 2px;padding:3px 9px;background:#3a4048}
.card .steps button.on{background:#c0392b}
button{margin:0 20px 12px;padding:6px 12px;border-radius:6px;border:0;background:#c0392b;color:#fff;cursor:pointer}
</style></head><body>
<h1>__TITLE__</h1>
<p class="hint">__HINT__</p>
__DEFECT_BUTTON__
<div id="grid"></div>
<script>
const MODELS = __DATA__;
const ORDER = __ORDER__;
const AUTO = __AUTO__;
const MAT = {Neon:{emit:1},Metal:{spec:0.35},Foil:{spec:0.5}};
let defect = false;

function matMul(a,b){const r=[];for(let i=0;i<3;i++)for(let j=0;j<3;j++){r[i*3+j]=a[i*3]*b[j]+a[i*3+1]*b[3+j]+a[i*3+2]*b[6+j];}return r;}
function rx(t){const c=Math.cos(t),s=Math.sin(t);return[1,0,0,0,c,-s,0,s,c];}
function ry(t){const c=Math.cos(t),s=Math.sin(t);return[c,0,s,0,1,0,-s,0,c];}
function rz(t){const c=Math.cos(t),s=Math.sin(t);return[c,-s,0,s,c,0,0,0,1];}
function apply(m,v){return[m[0]*v[0]+m[1]*v[1]+m[2]*v[2],m[3]*v[0]+m[4]*v[1]+m[5]*v[2],m[6]*v[0]+m[7]*v[1]+m[8]*v[2]];}
const D=Math.PI/180;

// Local-space polygons for each primitive (Roblox conventions: Cylinder axis = X, Ball diameter = min size).
function prim(shape,s){
  const [hx,hy,hz]=[s[0]/2,s[1]/2,s[2]/2]; const polys=[];
  if(shape==='Block'){
    const v=(x,y,z)=>[x*hx,y*hy,z*hz];
    const f=[[[1,-1,-1],[1,1,-1],[1,1,1],[1,-1,1]],[[-1,-1,1],[-1,1,1],[-1,1,-1],[-1,-1,-1]],
      [[-1,1,-1],[-1,1,1],[1,1,1],[1,1,-1]],[[-1,-1,1],[-1,-1,-1],[1,-1,-1],[1,-1,1]],
      [[1,-1,1],[1,1,1],[-1,1,1],[-1,-1,1]],[[-1,-1,-1],[-1,1,-1],[1,1,-1],[1,-1,-1]]];
    for(const q of f)polys.push(q.map(p=>v(...p)));
  }else if(shape==='Cylinder'){
    const r=Math.min(hy,hz),N=22,ring=[];
    for(let i=0;i<N;i++){const a=i/N*2*Math.PI;ring.push([Math.cos(a)*r,Math.sin(a)*r]);}
    for(let i=0;i<N;i++){const a=ring[i],b=ring[(i+1)%N];
      polys.push([[-hx,a[0],a[1]],[hx,a[0],a[1]],[hx,b[0],b[1]],[-hx,b[0],b[1]]]);}
    polys.push(ring.map(p=>[hx,p[0],p[1]]));
    polys.push(ring.slice().reverse().map(p=>[-hx,p[0],p[1]]));
  }else if(shape==='Wedge'){ // full height at +Z, zero height at -Z
    const a=[-hx,-hy,-hz],b=[hx,-hy,-hz],c=[hx,-hy,hz],d=[-hx,-hy,hz],e=[-hx,hy,hz],f=[hx,hy,hz];
    polys.push([a,b,c,d],[d,c,f,e],[a,e,f,b],[a,d,e],[b,f,c]);
  }else{ // Ball, Oval
    const r=Math.min(hx,hy,hz),[ex,ey,ez]=shape==='Oval'?[hx,hy,hz]:[r,r,r],LA=10,LO=16;
    const pt=(i,j)=>{const t=i/LA*Math.PI,p=j/LO*2*Math.PI;return[ex*Math.sin(t)*Math.cos(p),ey*Math.cos(t),ez*Math.sin(t)*Math.sin(p)];};
    for(let i=0;i<LA;i++)for(let j=0;j<LO;j++)polys.push([pt(i,j),pt(i,j+1),pt(i+1,j+1),pt(i+1,j)]);
  }
  return polys;
}

function buildMesh(m,step){
  const faces=[];
  for(const p of m.parts){
    if(p.step!==undefined&&step>0&&p.step>step)continue;
    const r=p.rot||[0,0,0];
    const R=matMul(matMul(rx(r[0]*D),ry(r[1]*D)),rz(r[2]*D)); // CFrame.Angles = X * Y * Z
    for(const poly of prim(p.shape,p.size)){
      faces.push({pts:poly.map(v=>{const w=apply(R,v);return[w[0]+p.pos[0],w[1]+p.pos[1],w[2]+p.pos[2]];}),
        color:p.color,mat:p.material,center:p.pos});
    }
  }
  return faces;
}

function shadeColor(c,k,mat){
  let col=c;
  if(defect)col=[c[0]*0.35+200*0.65,c[1]*0.35+40*0.65,c[2]*0.35+40*0.65];
  if(MAT[mat]&&MAT[mat].emit)return col.map(x=>Math.min(255,x*1.15)|0);
  const spec=(MAT[mat]&&MAT[mat].spec)||0;
  const f=0.35+0.65*k; const add=spec*Math.pow(k,8)*120;
  return col.map(x=>Math.min(255,x*f+add)|0);
}

function makeViewer(key){
  const m=MODELS[key]; let faces=buildMesh(m,0);
  const card=document.createElement('div');card.className='card';
  const cv=document.createElement('canvas');card.appendChild(cv);
  const meta=m.meta!==undefined?m.meta:`${key} · ${m.parts.length} деталей · хитбокс ${(m.hitbox||[]).join(' × ')}`;
  const nameEl=document.createElement('div');nameEl.className='name';nameEl.textContent=m.title;
  const metaEl=document.createElement('div');metaEl.className='meta';metaEl.textContent=meta;
  card.appendChild(nameEl);card.appendChild(metaEl);
  if(m.parts.some(p=>p.step!==undefined)){
    const row=document.createElement('div');row.className='steps';
    const btns=[1,2,3,4,5,0].map(k=>{
      const b=document.createElement('button');b.textContent=k?String(k):'Всё';
      b.onclick=()=>{faces=buildMesh(m,k);btns.forEach(x=>x.classList.toggle('on',x===b));redraw();};
      row.appendChild(b);return b;});
    btns[5].classList.add('on');
    card.appendChild(row);
  }
  document.getElementById('grid').appendChild(card);
  let yaw=-35*D,pitch=-25*D,drag=null,auto=AUTO;
  cv.addEventListener('pointerdown',e=>{drag=[e.clientX,e.clientY];auto=false;cv.setPointerCapture(e.pointerId);});
  const redraw=()=>{if(!AUTO)draw();};
  cv.addEventListener('pointermove',e=>{if(!drag)return;yaw+=(e.clientX-drag[0])*0.01;pitch=Math.max(-1.4,Math.min(1.4,pitch-(e.clientY-drag[1])*0.01));drag=[e.clientX,e.clientY];redraw();});
  cv.addEventListener('pointerup',()=>drag=null);
  const hb=m.hitbox?m.hitbox.map(x=>x/2):null;
  const ext=Math.max(...(m.hitbox||m.bounds));
  const box=!hb?[]:[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]].map(p=>[p[0]*hb[0],p[1]*hb[1],p[2]*hb[2]]);
  const edges=[[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
  const light=(()=>{const l=[0.4,0.8,0.45];const n=Math.hypot(...l);return l.map(x=>x/n);})();
  let img=null,zbuf=null;
  function draw(){
    if(auto)yaw+=0.006;
    const W=cv.clientWidth|0,H=cv.clientHeight|0;
    if(cv.width!==W||cv.height!==H||!img){cv.width=W;cv.height=H;}
    const ctx=cv.getContext('2d');
    if(!img||img.width!==W||img.height!==H){img=ctx.createImageData(W,H);zbuf=new Float32Array(W*H);}
    img.data.fill(0);zbuf.fill(Infinity);
    const V=matMul(rx(pitch),ry(yaw));
    const scale=Math.min(W,H)/(ext*1.35);
    const toScreen=w=>{const p=1/(1+w[2]*0.12/ext);return[W/2+w[0]*scale*p,H/2-w[1]*scale*p,w[2]];};
    const proj=v=>toScreen(apply(V,v));
    const wl=apply(V,light);const px=img.data;
    for(const f of faces){
      const w=f.pts.map(p=>apply(V,p));
      // diagonals of the first four points: a quad at the pole of a sphere has two equal points
      const e=w.length>3?[w[2],w[0],w[3],w[1]]:[w[1],w[0],w[2],w[0]];
      const u=e[0].map((x,i)=>x-e[1][i]),t=e[2].map((x,i)=>x-e[3][i]);
      let n=[u[1]*t[2]-u[2]*t[1],u[2]*t[0]-u[0]*t[2],u[0]*t[1]-u[1]*t[0]];
      const nl=Math.hypot(...n);if(nl<1e-9)continue;n=n.map(x=>x/nl);
      // orient the normal away from the part center so polygon winding does not matter
      const c=apply(V,f.center);let fc=[0,0,0];for(const p of w){fc[0]+=p[0];fc[1]+=p[1];fc[2]+=p[2];}
      fc=fc.map(x=>x/w.length);
      if(n[0]*(fc[0]-c[0])+n[1]*(fc[1]-c[1])+n[2]*(fc[2]-c[2])<0)n=n.map(x=>-x);
      const col=shadeColor(f.color,Math.max(0,n[0]*wl[0]+n[1]*wl[1]+n[2]*wl[2]),f.mat);
      const sp=w.map(toScreen);
      for(let q=1;q<sp.length-1;q++)raster(sp[0],sp[q],sp[q+1],col);
    }
    function raster(a,b,c2,col){
      const minX=Math.max(0,Math.floor(Math.min(a[0],b[0],c2[0]))),maxX=Math.min(W-1,Math.ceil(Math.max(a[0],b[0],c2[0])));
      const minY=Math.max(0,Math.floor(Math.min(a[1],b[1],c2[1]))),maxY=Math.min(H-1,Math.ceil(Math.max(a[1],b[1],c2[1])));
      const area=(b[0]-a[0])*(c2[1]-a[1])-(b[1]-a[1])*(c2[0]-a[0]);if(Math.abs(area)<1e-9)return;
      for(let y=minY;y<=maxY;y++){const yy=y+0.5;
        for(let x=minX;x<=maxX;x++){const xx=x+0.5;
          const w0=((b[0]-xx)*(c2[1]-yy)-(b[1]-yy)*(c2[0]-xx))/area;
          const w1=((c2[0]-xx)*(a[1]-yy)-(c2[1]-yy)*(a[0]-xx))/area;
          const w2=1-w0-w1;
          if(w0<-1e-4||w1<-1e-4||w2<-1e-4)continue;
          const z=w0*a[2]+w1*b[2]+w2*c2[2];const idx=y*W+x;
          if(z<zbuf[idx]){zbuf[idx]=z;const o=idx*4;px[o]=col[0];px[o+1]=col[1];px[o+2]=col[2];px[o+3]=255;}
        }}
    }
    ctx.clearRect(0,0,W,H);
    if(hb){const fy=-hb[1];const a=proj([-hb[0],fy,0]),b=proj([hb[0]+0.4,fy,0]);
      ctx.strokeStyle='rgba(255,200,60,.5)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();}
    // putImageData ignores compositing, so draw the model through an offscreen canvas
    off.width=W;off.height=H;off.getContext('2d').putImageData(img,0,0);ctx.drawImage(off,0,0);
    ctx.strokeStyle='rgba(200,210,220,.25)';ctx.lineWidth=1;ctx.setLineDash([4,4]);
    if(hb)for(const [i,j] of edges){const p=proj(box[i]),q=proj(box[j]);ctx.beginPath();ctx.moveTo(p[0],p[1]);ctx.lineTo(q[0],q[1]);ctx.stroke();}
    ctx.setLineDash([]);
    if(AUTO)requestAnimationFrame(draw);
  }
  const off=document.createElement('canvas');
  draw();
}
ORDER.forEach(makeViewer);
const defectBtn=document.getElementById('defect');
if(defectBtn)defectBtn.onclick=e=>{defect=!defect;e.target.textContent=defect?'Показать нормальные':'Показать как «Брак»';};
</script></body></html>
"""


DEFECT_BUTTON = '<button id="defect">Показать как «Брак»</button>'
MODELS_TITLE = "Модели продукции завода «Тарахтелка»"
MODELS_HINT = "Тяни мышкой, чтобы покрутить. Стрелка конвейера: вправо (+X). Серая рамка: физический хитбокс."


def render_html(models: dict, order: list, title: str, hint: str, card_min: str, canvas_h: str,
                auto: bool, defect_button: str) -> str:
    """Fills the preview page template. A model may omit hitbox (then it needs bounds) and may have meta."""
    html = HTML_TEMPLATE
    for key, value in (
        ("__TITLE__", title),
        ("__HINT__", hint),
        ("__CARD_MIN__", card_min),
        ("__CANVAS_H__", canvas_h),
        ("__AUTO__", "true" if auto else "false"),
        ("__DEFECT_BUTTON__", defect_button),
        ("__ORDER__", json.dumps(order, ensure_ascii=False)),
    ):
        html = html.replace(key, value)
    # Data goes last: it must not be scanned for placeholders. "</" is escaped so text cannot close the script.
    return html.replace("__DATA__", json.dumps(models, ensure_ascii=False).replace("</", "<\\/"))


def write_html(data: dict) -> None:
    HTML_OUT.parent.mkdir(exist_ok=True)
    html = render_html(data, list(data), MODELS_TITLE, MODELS_HINT, "300px", "240px", True, DEFECT_BUTTON)
    HTML_OUT.write_text(html, encoding="utf-8")
    print(f"Wrote {HTML_OUT}")


def main(partial: bool = False) -> None:
    data = load()
    errors = validate(data, partial)
    if errors:
        print(f"{len(errors)} problem(s) in {SPEC.name}:")
        for line in errors:
            print(f"  {line}")
        raise SystemExit(1)
    write_lua(data)
    write_html(data)


if __name__ == "__main__":
    main("--partial" in sys.argv[1:])
