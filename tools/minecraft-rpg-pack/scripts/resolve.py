import json,urllib.request,urllib.parse,sys
def get(u): return json.load(urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'modpack-helper'})))
out=[]
for s in sys.argv[2:]:
    p=get(f"https://api.modrinth.com/v2/project/{s}")
    q=urllib.parse.urlencode({'loaders':'["forge"]','game_versions':'["1.20.1"]'})
    v=get(f"https://api.modrinth.com/v2/project/{s}/version?{q}")
    rel=[x for x in v if x['version_type']=='release'] or v
    x=rel[0]; f=[a for a in x['files'] if a['primary']] or x['files']; f=f[0]
    env={'client':'required' if p['client_side']!='unsupported' else 'unsupported','server':'required' if p['server_side']!='unsupported' else 'unsupported'}
    out.append({'slug':s,'project_id':p['id'],'version':x['version_number'],'path':'mods/'+f['filename'],'hashes':{'sha1':f['hashes']['sha1'],'sha512':f['hashes']['sha512']},'env':env,'downloads':[f['url']],'fileSize':f['size'],'cs':p['client_side'],'ss':p['server_side']})
    print(s,x['version_number'],x['version_type'],f['filename'],p['client_side'],p['server_side'])
json.dump(out,open(sys.argv[1],'w'),indent=1)
