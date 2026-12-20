# Teaches Laya from teach/*.jsonl ({state, label}), on the RX 9070 XT, then checks it on real lines it never saw
# (teach/*_check.jsonl). Saves to heads/, which serve.py loads at start.
#   tools\laya\venv-teach\Scripts\python.exe -I tools\laya\teach.py
import json, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
os.environ["HIP_VISIBLE_DEVICES"] = "1"  # the 9070 XT (0 is the processor's own graphics)
os.environ["HF_HUB_CACHE"] = os.path.join(HERE, "hub"); os.environ["HF_HUB_OFFLINE"] = "1"
import torch
if not torch.cuda.is_available(): sys.exit("The graphics card isn't available, and teaching is never done on the processor.")
import laya
Q = json.load(open(os.path.join(HERE, "questions.json"), encoding="utf8"))
def load(name): return [json.loads(l) for l in open(os.path.join(HERE, "teach", name), encoding="utf8") if l.strip()]
rows = [{"state": r["state"], "gold": {k: r["label"]}} for k in Q for r in load(f"{k}.jsonl") + (load("for_him_jarvis.jsonl") if k == "for_him" else [])]
t = time.time(); agent = laya.Agent(vegaml=True, device="cuda"); print(f"loaded on {torch.cuda.get_device_name(0)} in {time.time() - t:.1f} s", flush=True)
t = time.time(); rep = agent.fit(rows, questions=Q)
print(f"learned {len(rows)} rows in {time.time() - t:.1f} s: {json.dumps({k: rep.get(k) for k in ('n_fit', 'n_calibrate', 'serving')}, default=str)[:400]}", flush=True)
agent.save_calibration(os.path.join(HERE, "heads"))
for k in Q:
    cases = load(f"{k}_check.jsonl"); tally = {}
    for c in cases:
        a = agent.predict(c["state"], {k: Q[k]})["answers"][k]; sure = a.get("route") == "auto"; got = a.get("choice")
        x = tally.setdefault(c["label"], {"n": 0, "right": 0, "sure": 0, "sure_right": 0}); x["n"] += 1; x["right"] += got == c["label"]; x["sure"] += sure; x["sure_right"] += sure and got == c["label"]
    print(k, json.dumps(tally))
