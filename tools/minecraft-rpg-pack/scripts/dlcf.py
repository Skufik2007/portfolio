import json,os,sys,re,urllib.request,urllib.parse,concurrent.futures as cf
lst=json.load(open(sys.argv[1],encoding='utf-8')); dest=sys.argv[2]
def one(e):
    fid=int(re.search(r'/download/(\d+)',e['url']).group(1)); fn=e['pattern']
    url=f"https://mediafilez.forgecdn.net/files/{fid//1000}/{fid%1000}/{urllib.parse.quote(fn)}"
    d=os.path.join(dest,e['destination']); os.makedirs(d,exist_ok=True); p=os.path.join(d,fn)
    if os.path.exists(p) and os.path.getsize(p)>0: return 'ok '+fn
    try:
        data=urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'modpack-helper'}),timeout=300).read()
        if fn.endswith(('.jar','.zip')) and data[:2]!=b'PK': return 'NOTZIP '+fn
        open(p,'wb').write(data); return f'ok {fn} {len(data)}'
    except Exception as ex: return f'FAIL {fn} {ex}'
with cf.ThreadPoolExecutor(8) as ex:
    for r in ex.map(one,lst): print(r,flush=True)
