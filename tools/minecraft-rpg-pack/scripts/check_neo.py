import sys,os,zipfile,re,json
try: import tomllib
except ImportError: sys.exit('need py3.11+')
d=sys.argv[1]; mods={}; deps=[]; dup=[]
BUILTIN={'minecraft':'1.21.1','neoforge':'21.1.999','java':'21','javafml':'4','fml':'4'}
def ver_of(z,v):
    if '${' in str(v):
        try:
            mf=z.read('META-INF/MANIFEST.MF').decode('utf-8','ignore')
            m=re.search(r'Implementation-Version:\s*(\S+)',mf); return m.group(1) if m else '?'
        except KeyError: return '?'
    return str(v)
def scan(z,src):
    try: t=tomllib.loads(z.read('META-INF/neoforge.mods.toml').decode('utf-8','ignore'))
    except KeyError: return
    except Exception as e: print('BAD TOML',src,e); return
    for m in t.get('mods',[]):
        mid=m['modId']; v=ver_of(z,m.get('version','?'))
        if mid in mods and mods[mid][1]!=src: dup.append((mid,mods[mid][1],src))
        mods.setdefault(mid,(v,src))
    for owner,lst in (t.get('dependencies') or {}).items():
        for x in lst if isinstance(lst,list) else []:
            req=x.get('mandatory', x.get('type','required')=='required')
            if x.get('type') in ('incompatible','discouraged'): deps.append((owner,x['modId'],x.get('versionRange',''),x['type'],src,x.get('side','BOTH')))
            elif req is True or req=='required': deps.append((owner,x['modId'],x.get('versionRange',''),'required',src,x.get('side','BOTH')))
def walk(path,src):
    with zipfile.ZipFile(path) as z:
        scan(z,src)
        for n in z.namelist():
            if n.startswith('META-INF/') and n.endswith('.jar'):
                import io
                try: walk(io.BytesIO(z.read(n)),src+'!'+os.path.basename(n))
                except Exception: pass
for f in sorted(os.listdir(d)):
    if f.endswith('.jar'): walk(os.path.join(d,f),f)
def key(v):
    return [int(p) if p.isdigit() else p for p in re.split(r'[.\-+_]',v.split('+')[0]) if p]
def cmp(a,b):
    ka,kb=key(a),key(b)
    for x,y in zip(ka,kb):
        if x==y: continue
        if isinstance(x,int) and isinstance(y,int): return (x>y)-(x<y)
        return (str(x)>str(y))-(str(x)<str(y))
    return (len(ka)>len(kb))-(len(ka)<len(kb))
def inrange(v,r):
    r=r.strip()
    if not r or r=='*' or v=='?': return True
    ok=False
    for part in re.findall(r'[\[\(][^\]\)]*[\]\)]',r) or [r]:
        if not part[0] in '[(': return True
        lo,_,hi=part[1:-1].partition(',') if ',' in part else (part[1:-1],None,part[1:-1])
        lo,hi=lo.strip(),(hi or '').strip()
        good=True
        if lo: c=cmp(v,lo); good&= c>0 or (c==0 and part[0]=='[')
        if hi: c=cmp(v,hi); good&= c<0 or (c==0 and part[-1]==']')
        ok|=good
    return ok
print('mods found:',len(mods))
for a in dup: print('DUPLICATE modId',a)
for owner,mid,r,typ,src,side in deps:
    have=BUILTIN.get(mid) or (mods[mid][0] if mid in mods else None)
    if typ=='required':
        if have is None: print('MISSING',mid,r,'needed by',owner,'(',src,') side',side)
        elif not inrange(have,r): print('VERSION?',mid,'have',have,'need',r,'by',owner,'(',src,')')
    else:
        if have is not None and inrange(have,r): print('INCOMPATIBLE',typ,mid,r,'declared by',owner,'(',src,')')
