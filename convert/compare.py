# 自分で変換したモデルと公式のモデルを、重みのレベルで比べる（GPU不要）。
# 改造（abliteration）で変わらないはずの重みが一致すれば、変換の形式は正しい。
import json, sys, os, urllib.request
import numpy as np
cfg = json.load(open("convert/compare.json"))
TOK = os.environ.get("HF_TOKEN", "")
def get(url, rng=None):
    req = urllib.request.Request(url)
    if rng: req.add_header("Range", f"bytes={rng[0]}-{rng[1]-1}")
    return urllib.request.urlopen(req, timeout=300).read()
def index(repo):
    for n in ("ndarray-cache.json", "tensor-cache.json"):
        try:
            d = json.loads(get(f"https://huggingface.co/{repo}/resolve/main/{n}")); print(repo, "uses", n); break
        except Exception as e: print(repo, n, e)
    out = {}
    for shard in d["records"]:
        for r in shard["records"]:
            out[r["name"]] = (shard["dataPath"], r)
    return out
def load(repo, idx, name):
    path, r = idx[name]
    b = get(f"https://huggingface.co/{repo}/resolve/main/{path}", (r["byteOffset"], r["byteOffset"] + r["nbytes"]))
    dt = {"float16": np.float16, "uint32": np.uint32, "float32": np.float32, "bfloat16": np.uint16}[r["dtype"]]
    return np.frombuffer(b, dt).reshape(r["shape"])
def deq(w, s):
    q = np.stack([(w >> (4 * i)) & 0xF for i in range(8)], -1).reshape(w.shape[0], -1).astype(np.float32)
    return (q - 7) * np.repeat(s.astype(np.float32), 32, axis=1)[:, : q.shape[1]]
A, B = cfg["ours"], cfg["official"]
ia, ib = index(A), index(B)
print("records", len(ia), len(ib), "same names", set(ia) == set(ib))
names = sorted(n for n in ia if any(k in n for k in cfg["layers"]))
names += [n for n in ia if "embed" in n or n.startswith("lm_head") or n == "model.norm.weight"]
for n in names:
    if not n.endswith("q_weight") and "scale" not in n and n.endswith("weight") is False: continue
    a, b = load(A, ia, n), load(B, ib, n)
    line = f"{n:60s} {str(a.shape):18s} exact={np.mean(a == b):.4f}"
    if n.endswith("q_weight"):
        sn = n.replace("q_weight", "q_scale")
        da, db = deq(a, load(A, ia, sn)), deq(b, load(B, ib, sn))
        line += f" relerr={np.linalg.norm(da - db) / np.linalg.norm(db):.4f} absmax_ours={np.abs(da).max():.3f} absmax_off={np.abs(db).max():.3f}"
    elif a.dtype == np.float16:
        fa, fb = a.astype(np.float32), b.astype(np.float32)
        line += f" relerr={np.linalg.norm(fa - fb) / (np.linalg.norm(fb) + 1e-9):.4f} nan={np.isnan(fa).sum()} inf={np.isinf(fa).sum()}"
    print(line, flush=True)
# 公式リポジトリの更新履歴（WebLLM 0.2.79 が読む形式から変わっていないか）
try:
    from huggingface_hub import HfApi
    for c in HfApi().list_repo_commits(B)[:8]: print("official commit", c.created_at, c.title)
    for c in HfApi().list_repo_commits(A)[:3]: print("ours commit", c.created_at, c.title)
    print("official mlc-chat-config", get(f"https://huggingface.co/{B}/resolve/main/mlc-chat-config.json")[:600])
    print("ours mlc-chat-config", get(f"https://huggingface.co/{A}/resolve/main/mlc-chat-config.json")[:600])
except Exception as e: print("history", e)
