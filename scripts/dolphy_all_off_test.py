import json, sys, types, time, os
SRC="/tmp/dolphy-src/dolphy-enhanced-main"; ASSETS=SRC+"/app/src/main/assets"
sys.path.insert(0, SRC+"/app/src/main/python")
import dolphy_runtime as rt
java=types.ModuleType("java"); java.jarray=lambda t:(lambda s:list(s)); java.jint=int
sys.modules["java"]=java

TX=[]
class AndroidApis:
    def assetsReadText(self, path, max_bytes=2_000_000):
        p=os.path.join(ASSETS,path)
        return open(p,encoding="utf-8",errors="replace").read()[:max_bytes] if os.path.isfile(p) else None
    def assetsList(self, path=""):
        p=os.path.join(ASSETS,path)
        if not os.path.isdir(p): return "[]"
        return json.dumps([{"name":n,"path":(path+"/"+n).lstrip("/"),"isDir":os.path.isdir(os.path.join(p,n))} for n in sorted(os.listdir(p))])
    def irHasEmitter(self): return True
    def usbDevicesJson(self): return "[]"
    def irTransmit(self, f, p): TX.append((int(f), list(p))); return True

class Bridge:
    def __init__(self): self.a=AndroidApis(); self.pre={}
    def getAndroid(self): return self.a
    def getDevice(self): return object()
    def registerModule(self,*a): return True
    def navigate(self,s): return True
    def refresh(self): return True
    def toast(self,t): return True
    def getSettingJson(self,k,f): return self.pre.get(k,f)
    def setSettingJson(self,k,v): self.pre[k]=v; return True
    def release(self): pass

src=open("dolphy-plugins/dolphy_all_off.dolphyplugin",encoding="utf-8").read()
sess=rt.create_session(src, Bridge(), json.dumps({"id":"dolphy_all_off","name":"All Off (IR)"}))
sess.start(); plug=sess.plugin
print("counts:",plug.signal_count,"total:",plug.total)
q1=plug.build_queue(); print("queue1:",len(q1))
q2=plug.build_queue(); print("queue2 (cached):",len(q2), "same:", q1==q2)
lab=[l for l,_,_ in q1]
print("labels with duplicate family:",sum(1 for l in lab if l.count("·")==2 and l.startswith(("TVs · TVs","Audio / soundbars · Audio"))))
print("labels with model:",sum(1 for l in lab if l.count("·")>=2))
print("sample:",lab[:3], lab[80:83])
# simulate sending without a real sleep
plug.gap_ms=0
plug.queue=q1
plug.stop_requested=False
plug.worker=plug.thread_module.Thread(target=plug._worker,daemon=True); plug.running=True
plug.worker.start(); plug.worker.join(timeout=120)
print("tx count:",len(TX),"status:",plug.status,"sent:",plug.sent)
bads=[p for _,p in TX if not p or any(v<=0 for v in p) or len(p)%2==0]
print("bad sent patterns:",len(bads))
print("ui after send:", json.loads(sess.render("main","{}"))["type"])
# stop path
plug.running=False; plug.start(); time.sleep(0.05); plug.stop()
print("stop() ok, status:",plug.status)
