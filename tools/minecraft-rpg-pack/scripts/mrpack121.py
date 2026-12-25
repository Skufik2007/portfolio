import json,subprocess,sys,time,urllib.parse,zipfile,os
sys.stdout.reconfigure(encoding='utf-8')
CURL=r'D:\Git\mingw64\bin\curl.exe'
def get(u):
    for i in range(6):
        r=subprocess.run([CURL,'-sfL','--max-time','60','-A','modpack-helper',u],capture_output=True)
        if r.returncode==0: return json.loads(r.stdout)
        time.sleep(3)
    raise RuntimeError('curl failed '+u)
LD,out,name=sys.argv[1],sys.argv[2],sys.argv[3]; slugs=sys.argv[4:]
q=urllib.parse.urlencode({'loaders':json.dumps([LD]),'game_versions':'["1.21.1"]'})
done={}; files=[]; queue=[(s,'requested') for s in slugs]
while queue:
    s,why=queue.pop(0)
    p=get(f"https://api.modrinth.com/v2/project/{s}"); pid=p['id']
    if pid in done: continue
    vs=get(f"https://api.modrinth.com/v2/project/{pid}/version?{q}")
    if not vs: print('NO VERSION',p['title'],'|',why); done[pid]=None; continue
    v=next((x for x in vs if x['version_type']=='release'),vs[0])
    f=next((x for x in v['files'] if x['primary']),v['files'][0])
    env={'client':'unsupported' if p['client_side']=='unsupported' else 'required','server':'unsupported' if p['server_side']=='unsupported' else 'required'}
    files.append({'path':'mods/'+f['filename'],'hashes':{'sha1':f['hashes']['sha1'],'sha512':f['hashes']['sha512']},'env':env,'downloads':[f['url']],'fileSize':f['size']})
    done[pid]=p['title']; print('OK',p['title'],v['version_number'],v['version_type'],'|',why)
    for d in v['dependencies']:
        if d['dependency_type']=='required' and d.get('project_id') and d['project_id'] not in done:
            queue.append((d['project_id'],'dep of '+p['title']))
deps={'minecraft':'1.21.1'}
if LD=='fabric':
    loaders=get('https://meta.fabricmc.net/v2/versions/loader/1.21.1')
    deps['fabric-loader']=next(l['loader']['version'] for l in loaders if l['loader']['stable'])
idx={'formatVersion':1,'game':'minecraft','versionId':'1.0.0','name':name,'files':files,'dependencies':deps}
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z: z.writestr('modrinth.index.json',json.dumps(idx,indent=1,ensure_ascii=False))
print('WROTE',out,len(files),'files',deps)
