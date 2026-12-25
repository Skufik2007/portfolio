"""Helpers: run(luau), cam(...), grab(path). CLI: rx.py file.lua | rx.py -c code"""
import sys,time,ctypes,ctypes.wintypes as w
from urllib.request import urlopen
from PIL import Image
u,g=ctypes.windll.user32,ctypes.windll.gdi32
try: ctypes.windll.shcore.SetProcessDpiAwareness(2)
except OSError: pass
for f in (u.GetWindowDC,g.CreateCompatibleDC,g.CreateCompatibleBitmap,g.SelectObject): f.restype=ctypes.c_void_p
def run(code):
    r=urlopen("http://127.0.0.1:8765/run",code.encode(),timeout=60).read().decode()
    if not r.startswith("OK"): raise SystemExit(r[:1500])
    return r[3:]
def hwnd(title="Photo.rbxlx"):
    out=[]
    @ctypes.WINFUNCTYPE(ctypes.c_bool,ctypes.c_void_p,ctypes.c_void_p)
    def cb(h,_):
        b=ctypes.create_unicode_buffer(300); u.GetWindowTextW(ctypes.c_void_p(h),b,300)
        if title in b.value and "Roblox Studio" in b.value: out.append(h)
        return True
    u.EnumWindows(cb,None); return out[0]
def window():
    h=ctypes.c_void_p(hwnd()); r=w.RECT(); u.GetWindowRect(h,ctypes.byref(r)); W,H=r.right-r.left,r.bottom-r.top
    dc=ctypes.c_void_p(u.GetWindowDC(h)); m=ctypes.c_void_p(g.CreateCompatibleDC(dc)); b=ctypes.c_void_p(g.CreateCompatibleBitmap(dc,W,H)); g.SelectObject(m,b)
    u.PrintWindow(h,m,2)
    class BI(ctypes.Structure): _fields_=[("s",w.DWORD),("w",w.LONG),("h",w.LONG),("p",w.WORD),("bc",w.WORD),("c",w.DWORD),("x",w.DWORD*7)]
    bi=BI(40,W,-H,1,32,0); buf=ctypes.create_string_buffer(W*H*4); g.GetDIBits(m,b,0,H,buf,ctypes.byref(bi),0)
    g.DeleteObject(b); g.DeleteDC(m); u.ReleaseDC(h,dc)
    return Image.frombuffer("RGB",(W,H),buf,"raw","BGRX",0,1).copy()
if __name__=="__main__":
    print(run(sys.argv[2] if sys.argv[1]=="-c" else open(sys.argv[1],encoding="utf-8").read()))
