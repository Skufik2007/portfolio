"""Static dependency check for a folder of Fabric mods (fabric.mod.json, nested jars)."""
import io
import json
import os
import re
import sys
import zipfile

BUILTIN = {"minecraft": "1.21.1", "java": "21", "fabricloader": "0.16.14"}
mods, deps = {}, []


def load_json(raw):
    txt = raw.decode("utf-8", "ignore")
    txt = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", txt)
    return json.loads(txt, strict=False)


def scan(z, src):
    try:
        meta = load_json(z.read("fabric.mod.json"))
    except KeyError:
        return
    except Exception as e:  # noqa: BLE001
        print("BAD JSON", src, e)
        return
    mid, ver = meta.get("id"), str(meta.get("version", "?"))
    mods.setdefault(mid, (ver, src))
    for p in meta.get("provides", []) or []:
        mods.setdefault(p, (ver, src))
    for dep, pred in (meta.get("depends") or {}).items():
        deps.append((mid, dep, pred if isinstance(pred, list) else [pred], src))
    for j in meta.get("jars", []) or []:
        try:
            walk(io.BytesIO(z.read(j["file"])), src + "!" + os.path.basename(j["file"]))
        except Exception:  # noqa: BLE001
            pass


def walk(path, src):
    with zipfile.ZipFile(path) as z:
        scan(z, src)


def key(v):
    v = v.split("+")[0]
    main, _, pre = v.partition("-")
    nums = [int(x) if x.isdigit() else 0 for x in re.split(r"[.]", main) if x != ""]
    return nums, pre


def cmp(a, b):
    (na, pa), (nb, pb) = key(a), key(b)
    n = max(len(na), len(nb))
    na, nb = na + [0] * (n - len(na)), nb + [0] * (n - len(nb))
    if na != nb:
        return (na > nb) - (na < nb)
    if pa == pb:
        return 0
    if not pa:
        return 1
    if not pb:
        return -1
    return (pa > pb) - (pa < pb)


def match_one(v, p):
    p = p.strip()
    if p in ("*", ""):
        return True
    for part in p.split():
        m = re.match(r"(>=|<=|>|<|=|~|\^)?(.*)", part)
        op, t = m.group(1) or "=", m.group(2)
        if t.endswith((".x", ".X", ".*")):
            base = t[:-2]
            if not (v == base or v.startswith(base + ".") or v.startswith(base + "-") or v.startswith(base + "+")):
                return False
            continue
        c = cmp(v, t)
        if op == ">=" and c < 0: return False
        if op == ">" and c <= 0: return False
        if op == "<=" and c > 0: return False
        if op == "<" and c >= 0: return False
        if op == "=" and c != 0: return False
        if op in ("~", "^"):
            tn = key(t)[0]
            vn = key(v)[0]
            depth = 2 if op == "~" else 1
            if c < 0 or vn[:depth] != tn[:depth]:
                return False
    return True


def main(folder):
    for f in sorted(os.listdir(folder)):
        if f.endswith(".jar"):
            walk(os.path.join(folder, f), f)
    print("mods found:", len(mods))
    for owner, dep, preds, src in deps:
        have = BUILTIN.get(dep) or (mods[dep][0] if dep in mods else None)
        if have is None:
            print("MISSING", dep, preds, "needed by", owner, "(", src, ")")
        elif dep != "fabricloader" and not any(match_one(have, p) for p in preds):
            print("VERSION?", dep, "have", have, "need", preds, "by", owner, "(", src, ")")


if __name__ == "__main__":
    main(sys.argv[1])
