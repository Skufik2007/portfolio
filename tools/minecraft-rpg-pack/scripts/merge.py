import json,sys
base,addons,out=sys.argv[1:4]
d=json.load(open(base,encoding='utf-8')); a=json.load(open(addons))
ids={f['downloads'][0].split('/')[4] for f in d['files']}
for m in a:
    if m['project_id'] in ids: print('already in pack:',m['slug']); continue
    d['files'].append({k:m[k] for k in ('path','hashes','env','downloads','fileSize')})
    print('added',m['slug'])
d['name']='Better MC RPG'; d['versionId']='bmc4-v59-rpg1'
d['summary']='Better MC [FORGE] BMC4 v59 + RPG layer (magic, leveling, combat, loot)'
json.dump(d,open(out,'w',encoding='utf-8'),indent=1,ensure_ascii=False)
print(len(d['files']),'files')
