# mk2.sh <scene letters> <place name>
cd "$(dirname "$0")"; sed -e "s/@ONLY@/$1/" scenes.lua > shots.tmp.lua; bash mk.sh shots.tmp.lua "$2"
cd place && "/d/Проекты cloude/zavod-tarahtelka/tools/selene/selene.exe" --display-style=quiet src/ServerScriptService/Photo.server.lua 2>&1 | grep -v "unused_variable\|shadowing" | head -8
