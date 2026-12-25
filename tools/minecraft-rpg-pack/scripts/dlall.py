import json,sys,os,hashlib,urllib.request,concurrent.futures as cf,time
idx,dest=sys.argv[1],sys.argv[2]
files=json.load(open(idx,encoding='utf-8'))['files']; os.makedirs(dest,exist_ok=True)
def one(f):
    p=os.path.join(dest,os.path.basename(f['path']))
    if os.path.exists(p) and hashlib.sha512(open(p,'rb').read()).hexdigest()==f['hashes']['sha512']: return 'ok'
    for t in range(4):
        try:
            data=urllib.request.urlopen(urllib.request.Request(f['downloads'][0],headers={'User-Agent':'modpack-helper'}),timeout=300).read()
            if hashlib.sha512(data).hexdigest()!=f['hashes']['sha512']: raise Exception('hash mismatch')
            open(p,'wb').write(data); return 'ok'
        except Exception as e: err=e; time.sleep(2)
    return 'FAIL '+f['path']+' '+str(err)
t=time.time(); n=0
with cf.ThreadPoolExecutor(12) as ex:
    for r in ex.map(one,files):
        n+=1
        if r!='ok': print(r,flush=True)
        if n%20==0: print(n,'/',len(files),int(time.time()-t),'s',flush=True)
print('DONE',n,int(time.time()-t),'s')
