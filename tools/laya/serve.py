# Laya (Apache 2.0, github.com/NandhaKishorM/laya), James's decision model, on the processor, for src/laya.js.
#   POST /decide {"state": "...", "questions": {...}}  ->  {"answers": {...}, "ms": n}
#   GET  /health                                       ->  200 once loaded
import json, os, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
os.environ["HF_HUB_CACHE"] = os.path.join(HERE, "hub")  # its own copy of the model files; never a download
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
PORT = int(os.environ.get("LAYA_PORT", "4818"))
THREADS = int(os.environ.get("LAYA_THREADS", "12"))
HEADS = os.path.join(HERE, "heads")
# venv must hold the processor build of torch (+cpu): the graphics card build (venv-teach, for teach.py) takes 16.8 s a
# call here instead of 0.3.
lock = threading.Lock()
agent = None

def load():
    global agent
    import torch
    torch.set_num_threads(THREADS)
    import laya
    t = time.time()
    a = laya.Agent(vegaml=True, device="cpu")
    if os.path.isdir(HEADS): a.load_calibration(HEADS); print("taught heads loaded", flush=True)
    a.predict("warm up", {"w": {"type": "noul", "instructions": "Is this a test?"}})
    agent = a
    print(f"loaded in {time.time() - t:.1f} s", flush=True)

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self): self.send(200 if agent else 503, {"ok": bool(agent)})
    def do_POST(self):
        if not agent: return self.send(503, {"error": "still loading"})
        try:
            req = json.loads(self.rfile.read(int(self.headers.get("content-length", 0))))
            t = time.time()
            with lock: out = agent.predict(req["state"], req["questions"])
            self.send(200, {"answers": out.get("answers", {}), "ms": round((time.time() - t) * 1000)})
        except Exception as e: self.send(400, {"error": f"{type(e).__name__}: {e}"})

if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try: load()
    except Exception as e: print(f"load failed: {e}", flush=True); sys.exit(1)
    threading.Event().wait()
