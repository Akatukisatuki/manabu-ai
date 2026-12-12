"""改造版のAI（Gemma 4 / Qwen3.5 など）を WebLLM 用（MLC形式）に変換して、Hugging Face に置くスクリプト。

GitHub Actions の中で動きます。HF_TOKEN（Hugging Face の書き込み用トークン）を使います。
変換後の重みが公式の MLC 版と同じ形かを確かめ、同じときだけアップロードします。
"""
import json, os, shutil, subprocess, sys
from pathlib import Path
from huggingface_hub import HfApi, snapshot_download

req = json.loads(Path("convert/request.json").read_text())
token = os.environ["HF_TOKEN"]
api = HfApi(token=token)
work = Path(os.environ.get("WORK", "/mnt/work"))
work.mkdir(parents=True, exist_ok=True)
result = {"ok": False}

def done(**kw):
    result.update(kw)
    Path("status").mkdir(exist_ok=True)
    Path("status/result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2))
    print("RESULT", json.dumps(result, ensure_ascii=False))
    sys.exit(0 if result["ok"] else 1)

user = api.whoami()["name"]
result["hf_user"] = user
print("Hugging Face user:", user)

# 1. 変換元を選ぶ（最初に見つかったもの）
source = None
def usable(mid):
    """公開されていて、利用申請（gated）が要らないものだけ使う"""
    try:
        info = api.model_info(mid)
    except Exception as e:
        print("not found:", mid, type(e).__name__)
        return False
    if getattr(info, "gated", False):
        print("gated (skip):", mid)
        result.setdefault("skipped_gated", []).append(mid)
        return False
    return True

for c in req["candidates"]:
    if usable(c):
        source = c
        break
if not source and req.get("search"):
    # 候補が無ければ、ダウンロード数の多い順に探す（GGUF などの別形式は除く）
    found = [m.id for m in api.list_models(search=req["search"], sort="downloads", limit=30)]
    result["search_results"] = found[:15]
    print("search results:", found)
    for mid in found:
        low = mid.lower()
        if any(k in low for k in ("gguf", "mlc", "awq", "gptq", "mlx", "onnx", "exl", "-fp8", "bnb", "2507", "base")):
            continue
        if usable(mid):
            source = mid
            break
if not source:
    done(error="変換元の改造版モデルが見つかりませんでした")
result["source"] = source
print("source:", source)

# 2. ダウンロード
src = Path(snapshot_download(source, local_dir=work / "src", allow_patterns=["*.json", "*.safetensors", "*.model", "*.txt", "tokenizer*"], token=token))
official = Path(snapshot_download(req["official_mlc"], local_dir=work / "official", allow_patterns=["*.json", "*.model", "*.txt", "tokenizer*"], token=token))
print("source files:", sorted(p.name for p in src.iterdir()))
print("official files:", sorted(p.name for p in official.iterdir()))
# 新しい transformers は rope_theta を rope_parameters の中に書くので、MLC が読める形に戻す
cfg_path = src / "config.json"
src_cfg = json.loads(cfg_path.read_text())
if "rope_theta" not in src_cfg:
    rt = (src_cfg.get("rope_parameters") or {}).get("rope_theta") or json.loads((official / "mlc-chat-config.json").read_text())["model_config"].get("rope_theta")
    if rt:
        src_cfg["rope_theta"] = rt
        cfg_path.write_text(json.dumps(src_cfg, indent=2))
        print("filled rope_theta:", rt)

# 3. 変換
out = work / "out"
cmd = [sys.executable, str(Path(__file__).with_name("run_mlc.py")), "convert_weight", str(src), "--quantization", req["quantization"], "--device", "cpu", "-o", str(out)]
# 公式版と同じ形（例：文章だけの版）で変換する
try:
    official_type = json.loads((official / "mlc-chat-config.json").read_text()).get("model_type")
except Exception:
    official_type = None
if official_type:
    cmd += ["--model-type", official_type]
    result["model_type"] = official_type
print("run:", " ".join(cmd), flush=True)
r = subprocess.run(cmd)
if r.returncode != 0:
    done(error=f"convert_weight が失敗しました（終了コード {r.returncode}）")

# 4. 公式版と同じ形か確かめる
def records(d):
    for name in ("tensor-cache.json", "ndarray-cache.json"):
        p = d / name
        if p.exists():
            data = json.loads(p.read_text())
            recs = {}
            for shard in data["records"]:
                for t in shard["records"]:
                    recs[t["name"]] = (tuple(t["shape"]), t["dtype"], t.get("format"))
            return name, recs
    return None, {}
on, orec = records(official)
mn, mrec = records(out)
result["cache_files"] = [on, mn]
missing = sorted(set(orec) - set(mrec))
extra = sorted(set(mrec) - set(orec))
diff = sorted(k for k in set(orec) & set(mrec) if orec[k] != mrec[k])
result["compare"] = {"official": len(orec), "ours": len(mrec), "missing": missing[:20], "extra": extra[:20], "different": diff[:20]}
if not orec or not mrec or missing or extra or diff:
    done(error="変換した重みの形が公式版と一致しません")

# 記録ファイルの項目の並び（古い WebLLM が読む項目）も公式版と同じか確かめる
def keyset(d, name):
    data = json.loads((d / name).read_text())
    shard = data["records"][0]
    return sorted(data), sorted(shard), sorted(shard["records"][0])
result["keys"] = {"official": keyset(official, on), "ours": keyset(out, mn)}
if keyset(official, on) != keyset(out, mn):
    done(error="変換した重みの記録ファイルの形式が公式版と違います")

# 公式版が持っている名前（ndarray-cache.json など）で、こちらの記録も置く
CACHE_NAMES = ("tensor-cache.json", "ndarray-cache.json")
for name in CACHE_NAMES:
    if (official / name).exists() and not (out / name).exists():
        shutil.copy2(out / mn, out / name)
result["cache_written"] = sorted(n for n in CACHE_NAMES if (out / n).exists())

# 5. 公式版の設定とトークナイザーを使う（重みだけ差し替える）
for p in official.iterdir():
    if p.is_file() and p.name not in CACHE_NAMES:
        shutil.copy2(p, out / p.name)
(out / "README.md").write_text(f"""---
base_model: {source}
tags: [mlc-llm, web-llm, abliterated]
---
# {req['target_name']}

{source} を MLC/WebLLM 用に {req['quantization']} で変換したものです。
設定・トークナイザーは {req['official_mlc']} と同じものを使い、重みだけを差し替えています。
元モデルのライセンスに従ってください。
""")

# 6. アップロード（WebLLM から読めるよう公開リポジトリ）
repo = f"{user}/{req['target_name']}"
api.create_repo(repo, repo_type="model", private=False, exist_ok=True)
api.upload_folder(folder_path=str(out), repo_id=repo, repo_type="model", commit_message=f"Convert {source} to MLC {req['quantization']}")
files = api.list_repo_files(repo)
done(ok=True, repo=repo, url=f"https://huggingface.co/{repo}", files=len(files))
