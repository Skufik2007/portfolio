import json,urllib.request,urllib.parse,sys
def get(u):
    try: return json.load(urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'modpack-helper'}),timeout=60))
    except Exception: return None
names=["Biomes O' Plenty","Geophilic","Vanilla Backport","Tectonic","Climate Rivers","Snow Under Trees","Simple Snowy Fix","Biome Dither","Biome Music","YUNG's Cave Biomes","Galosphere","Deeper and Darker","The Undergarden","Jaden's Nether Expansion","Gardens of the Dead","Bygone Nether","Hearths","Soulful Nether","Better End","YUNG's Better End Island","The Aether","Aether Redux","Deep Aether","Blue Skies","TerraBlender","AeroBlender","Lithostitched","Nature's Compass"]
out=[]
for n in names:
    s=get("https://api.modrinth.com/v2/search?"+urllib.parse.urlencode({'query':n,'facets':json.dumps([["project_type:mod"]]),'limit':5}))
    hits=s['hits'] if s else []
    h=next((x for x in hits if x['title'].lower().replace("'","")==n.lower().replace("'","")),None) or next((x for x in hits if n.lower().split()[-1] in x['title'].lower()),None)
    if not h: print(f"{n:28}| NOT FOUND"); out.append({'name':n}); continue
    row={'name':n,'slug':h['slug'],'title':h['title'],'id':h['project_id']}
    for ld in ('neoforge','fabric','forge'):
        v=get(f"https://api.modrinth.com/v2/project/{h['slug']}/version?"+urllib.parse.urlencode({'loaders':json.dumps([ld]),'game_versions':'["1.21.1"]'})) or []
        row[ld]=v[0]['version_number'] if v else None
    out.append(row)
    print(f"{n:28}| {h['slug']:32}| neo={row['neoforge']} | fabric={row['fabric']} | forge={row['forge']}")
json.dump(out,open('scripts/biomes121.json','w'),indent=1)
