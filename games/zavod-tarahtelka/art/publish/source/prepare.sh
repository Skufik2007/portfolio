# prepare.sh <game folder>: makes place/, a copy of the game used only for shooting; the game itself is not changed
set -e; cd "$(dirname "$0")"; [ -e place ] && { echo "place/ already exists"; exit 1; }
mkdir place; for f in build.py data models preview roblox.yml selene.toml src tools; do cp -r "$1/$f" place/; done
rm place/src/ServerScriptService/TycoonServer.server.lua                        # no game loop, only the photo script runs
sed -i 's/^\( *\)lint()\(\r\?\)$/\1pass\2/' place/build.py
cd place/src
sed -i 's/^local RIG_TIME = [0-9.]*/local RIG_TIME = 1e6/' ReplicatedFirst/Client/BlastFx.lua                # explosions live as long as the frames are taken
sed -i 's/^local Debris = game:GetService("Debris")/local Debris: any = { AddItem = function(...) end }/' ReplicatedFirst/Client/Explosions.lua ReplicatedFirst/Client/FxUtil.lua
sed -i 's/^return LineService/LineService.dress = dressBelt\nreturn LineService/' ServerScriptService/Server/LineService.lua
grep -q "RIG_TIME = 1e6" ReplicatedFirst/Client/BlastFx.lua; grep -q "AddItem = function" ReplicatedFirst/Client/Explosions.lua; grep -q "AddItem = function" ReplicatedFirst/Client/FxUtil.lua; grep -q "LineService.dress" ServerScriptService/Server/LineService.lua
echo "place/ is ready"
