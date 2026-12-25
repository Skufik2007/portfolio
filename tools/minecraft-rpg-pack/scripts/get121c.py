import json,urllib.request,urllib.parse,hashlib,os,sys
sys_ = __import__("sys"); sys_.stdout.reconfigure(encoding="utf-8")
import subprocess
import time
def fetch(u):
    last=None
    for i in range(6):
        r=subprocess.run([r'D:\Git\mingw64\bin\curl.exe','-sfL','--max-time','300','-A','modpack-helper',u],capture_output=True)
        if r.returncode==0: return r.stdout
        last=r.returncode; time.sleep(3)
    raise RuntimeError(f'curl exit {last} for {u}')
def get(u): return json.loads(fetch(u))
LD=sys.argv[1]; dest=sys.argv[2]; slugs=sys.argv[3:]
os.makedirs(dest,exist_ok=True)
q=urllib.parse.urlencode({'loaders':json.dumps([LD]),'game_versions':'["1.21.1"]'})
done={}; queue=[(s,'requested') for s in slugs]
while queue:
    s,why=queue.pop(0)
    p=get(f"https://api.modrinth.com/v2/project/{s}"); pid=p['id']
    if pid in done: continue
    vs=get(f"https://api.modrinth.com/v2/project/{pid}/version?{q}")
    if not vs: print('NO VERSION',p['title'],'(',why,')'); done[pid]=None; continue
    v=next((x for x in vs if x['version_type']=='release'),vs[0])
    f=next((x for x in v['files'] if x['primary']),v['files'][0])
    data=fetch(f['url'])
    assert hashlib.sha512(data).hexdigest()==f['hashes']['sha512'],'hash '+f['filename']
    open(os.path.join(dest,f['filename']),'wb').write(data)
    done[pid]=(p['title'],v['version_number'],v['version_type'],why,f['filename'])
    print('OK',p['title'],v['version_number'],v['version_type'],'|',why)
    for d in v['dependencies']:
        if d['dependency_type']=='required' and d.get('project_id') and d['project_id'] not in done:
            queue.append((d['project_id'],'dep of '+p['title']))
json.dump(done,open(os.path.join(dest,'..','manifest.json'),'w',encoding='utf-8'),indent=1,ensure_ascii=False)
