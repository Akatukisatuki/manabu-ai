# 変換したリポジトリのファイルが全部そろって取得できるか、速さも含めて確かめる
import json, sys, time, urllib.request
repo = sys.argv[1]
base = f"https://huggingface.co/{repo}/resolve/main/"
def head(path):
    req = urllib.request.Request(base + path, method="HEAD")
    try:
        r = urllib.request.urlopen(req, timeout=60); return r.status, r.headers.get("Content-Length"), r.url.split("/")[2]
    except Exception as e: return "ERR", str(e)[:120], ""
idx = None
for n in ("ndarray-cache.json", "tensor-cache.json", "mlc-chat-config.json", "tokenizer.json", "tokenizer_config.json"):
    print(n, head(n))
idx = json.loads(urllib.request.urlopen(base + "ndarray-cache.json", timeout=60).read())
shards = idx["records"]; print("shards", len(shards), "total MB", sum(s["nbytes"] for s in shards) // 2**20)
bad = 0
for s in shards:
    st, ln, host = head(s["dataPath"])
    ok = st == 200 and str(ln) == str(s["nbytes"])
    if not ok: bad += 1; print("BAD", s["dataPath"], st, ln, s["nbytes"])
print("bad shards", bad, "redirect host", host)
t = time.time(); b = urllib.request.urlopen(base + shards[0]["dataPath"], timeout=300).read()
print("first shard", len(b), "bytes in", round(time.time() - t, 1), "s")
