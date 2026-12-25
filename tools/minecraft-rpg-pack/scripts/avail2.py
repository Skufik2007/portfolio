import json,urllib.request,urllib.parse,sys
def get(u):
    try: return json.load(urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'modpack-helper'})))
    except Exception as e: return None
q=urllib.parse.urlencode({'loaders':'["forge"]','game_versions':'["1.20.1"]'})
for s in sys.argv[1:]:
    p=get(f"https://api.modrinth.com/v2/project/{s}")
    if not p: print(s,'-> no project'); continue
    v=get(f"https://api.modrinth.com/v2/project/{s}/version?{q}") or []
    print(s,'|',p['title'],'|',p['downloads'],'|', (v[0]['version_number']+' '+v[0]['date_published'][:10]) if v else 'NO forge 1.20.1','|',p['description'][:70])
