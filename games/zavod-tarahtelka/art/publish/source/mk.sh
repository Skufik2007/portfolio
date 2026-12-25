# mk.sh <shots file> <place name>: puts the shots into the photo script and builds the temporary place
cd "$(dirname "$0")"; export PYTHONUTF8=1
[ -f photo.base.lua ] || cp place/src/ServerScriptService/Photo.server.lua photo.base.lua
py - "$1" <<'P'
import sys
s=open("photo.base.lua",encoding="utf-8").read(); assert "--SHOTS--" in s
open("place/src/ServerScriptService/Photo.server.lua","w",encoding="utf-8").write(s.replace("--SHOTS--",open(sys.argv[1],encoding="utf-8").read()))
P
(cd place && py build.py | tail -1) && cp place/ZavodTarahtelka.rbxlx "$2.rbxlx" && ls -la "$2.rbxlx" | cut -c1-200
