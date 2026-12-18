"""AIをゼロから育てる。途中で Ctrl+C を押して止めても、同じコマンドでその続きから再開できる。

  python train.py --size mame     # お試し（約2300万。1〜2時間）
  python train.py --size ko       # 本番（約1億1000万。1日前後）
  python train.py --size oya      # じっくり（約3億5000万。数日〜1週間）

育つ様子は、別の画面で python view.py を動かしてブラウザで見られる。
"""
import argparse
import json
import math
import os
import time

import numpy as np
import sentencepiece as spm
import torch

from model import GPT, SIZES, Config

DEF = {  # 読ませる量（トークン）、1回に読む数、何回分まとめて学ぶか、学ぶ速さ
    "mame": dict(tokens=5e8, batch=32, accum=4, lr=1e-3),
    "ko": dict(tokens=2.5e9, batch=8, accum=32, lr=6e-4),
    "oya": dict(tokens=7e9, batch=4, accum=64, lr=3e-4),
}
PROMPTS = ["昔々、ある村に", "日本の首都は", "猫は", "今日はとても"]

ap = argparse.ArgumentParser()
ap.add_argument("--size", default="mame", choices=list(SIZES))
ap.add_argument("--run", help="育てるAIの名前（既定は大きさの名前）")
ap.add_argument("--tokens", type=float)
ap.add_argument("--batch", type=int, help="GPUのメモリが足りないときは小さくする")
ap.add_argument("--accum", type=int)
ap.add_argument("--lr", type=float)
ap.add_argument("--data", default="data")
ap.add_argument("--eval-min", type=float, default=10, help="何分ごとに成長を記録するか")
ap.add_argument("--no-compile", action="store_true", help="高速化（torch.compile）を使わない")
ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
args = ap.parse_args()
d = DEF[args.size]
for k in d:
    if getattr(args, k) is None:
        setattr(args, k, d[k])
run = args.run or args.size
rdir = os.path.join("runs", run)
os.makedirs(rdir, exist_ok=True)
dev = args.device
cuda = dev.startswith("cuda")

meta = json.load(open(os.path.join(args.data, "meta.json"), encoding="utf-8"))
sp = spm.SentencePieceProcessor(model_file=os.path.join(args.data, "tok.model"))
NL = meta.get("nl", "<n>")
train = np.memmap(os.path.join(args.data, "train.bin"), dtype=np.uint16, mode="r")
val = np.memmap(os.path.join(args.data, "val.bin"), dtype=np.uint16, mode="r")
if len(val) < 2 * SIZES[args.size]["ctx"] + 2:  # 文章が少ないときは、テストにも学習用の文章を使う
    val = train

cfg = Config(vocab=sp.vocab_size(), **SIZES[args.size])
torch.manual_seed(1)
model = GPT(cfg).to(dev)
tps = args.batch * cfg.ctx * args.accum  # 1歩で読むトークン数
total = math.ceil(args.tokens / tps)
warm = max(50, total // 50)

decay = [p for p in model.parameters() if p.dim() >= 2]
nodecay = [p for p in model.parameters() if p.dim() < 2]
opt = torch.optim.AdamW([{"params": decay, "weight_decay": 0.1}, {"params": nodecay, "weight_decay": 0.0}],
                        lr=args.lr, betas=(0.9, 0.95), fused=cuda)

ckpt_path = os.path.join(rdir, "ckpt.pt")
prog_path = os.path.join(rdir, "progress.json")
step, elapsed = 0, 0.0
prog = {"run": run, "size": args.size, "params": model.params(), "ctx": cfg.ctx, "target_tokens": int(total * tps),
        "tokens_per_step": tps, "total_steps": total, "chars_per_token": meta.get("chars_per_token", 1.5),
        "loss": [], "val": [], "diary": [], "started": time.time()}
if os.path.exists(ckpt_path):
    ck = torch.load(ckpt_path, map_location=dev)
    model.load_state_dict(ck["model"])
    opt.load_state_dict(ck["opt"])
    step, elapsed = ck["step"], ck.get("elapsed", 0.0)
    if os.path.exists(prog_path):
        prog.update({k: v for k, v in json.load(open(prog_path, encoding="utf-8")).items() if k in ("loss", "val", "diary", "started")})
    print(f"続きから再開します（{step}/{total}歩目）")
print(f"{run}: 数値 {model.params() / 1e6:.1f}M個 / 1歩 {tps:,}トークン / 全{total:,}歩 / 読む量 {total * tps / 1e8:.1f}億トークン / {dev}")

fwd = model
if cuda and not args.no_compile:
    fwd = torch.compile(model)


def batch(src, n):
    ix = np.random.randint(0, len(src) - cfg.ctx - 1, n)
    x = torch.from_numpy(np.stack([src[i:i + cfg.ctx].astype(np.int64) for i in ix]))
    y = torch.from_numpy(np.stack([src[i + 1:i + 1 + cfg.ctx].astype(np.int64) for i in ix]))
    if cuda:
        return x.pin_memory().to(dev, non_blocking=True), y.pin_memory().to(dev, non_blocking=True)
    return x.to(dev), y.to(dev)


def autocast():
    return torch.autocast("cuda", dtype=torch.bfloat16) if cuda else torch.autocast("cpu", enabled=False)


def lr_at(s):
    if s < warm:
        return args.lr * (s + 1) / warm
    r = min(1.0, (s - warm) / max(1, total - warm))
    return args.lr * (0.1 + 0.9 * 0.5 * (1 + math.cos(math.pi * r)))


def save_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False)
    os.replace(tmp, path)


@torch.no_grad()
def checkpoint(note=""):
    model.eval()
    losses = []
    for _ in range(20 if cuda else 4):
        x, y = batch(val, args.batch)
        with autocast():
            losses.append(model(x, y)[1].item())
    vl = sum(losses) / len(losses)
    torch.manual_seed(0)
    texts = []
    for p in PROMPTS:
        ids = torch.tensor([sp.encode(p)], device=dev)
        with autocast():
            out = model.generate(ids, 60 if cuda else 20, temperature=0.8, top_k=50, stop=sp.eos_id())
        t = sp.decode(out[0, ids.shape[1]:].tolist()).replace(NL, "\n")
        texts.append({"p": p, "t": t})
    model.train()
    toks = step * tps
    prog["val"].append([step, round(vl, 4)])
    prog["diary"].append({"step": step, "tokens": toks, "hours": round(elapsed / 3600, 2), "val": round(vl, 3), "texts": texts, "note": note})
    prog.update(step=step, tokens=toks, elapsed=elapsed, updated=time.time())
    tmp = ckpt_path + ".tmp"
    torch.save({"model": model.state_dict(), "opt": opt.state_dict(), "step": step, "elapsed": elapsed,
                "cfg": cfg.__dict__, "size": args.size}, tmp)
    os.replace(tmp, ckpt_path)
    save_json(prog_path, prog)
    books = toks * prog["chars_per_token"] / 100000
    print(f"\n=== 記録（{step}歩目・文庫本{books:,.0f}冊分を読んだ・テストの誤差 {vl:.3f}）===")
    for x in texts:
        print(f"  {x['p']}{x['t'][:80]}")
    print()


if step == 0:
    checkpoint("生まれたて")
model.train()
last_eval = time.time()
t_log, tok_log = time.time(), 0
try:
    while step < total:
        t_step = time.time()
        for gr in opt.param_groups:
            gr["lr"] = lr_at(step)
        acc = torch.zeros((), device=dev)
        for _ in range(args.accum):
            x, y = batch(train, args.batch)
            with autocast():
                try:
                    _, loss = fwd(x, y)
                except Exception as e:  # 高速化がうまく動かない環境では、普通の動かし方に戻す
                    if fwd is model:
                        raise
                    print(f"高速化（torch.compile）が使えないので、普通の動かし方に戻します：{str(e)[:120]}")
                    fwd = model
                    _, loss = fwd(x, y)
            (loss / args.accum).backward()
            acc += loss.detach() / args.accum
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        opt.zero_grad(set_to_none=True)
        step += 1
        elapsed += time.time() - t_step
        tok_log += tps
        if step % 10 == 0 or step == total:
            lv = acc.item()
            speed = tok_log / (time.time() - t_log)
            t_log, tok_log = time.time(), 0
            eta = (total - step) * tps / max(speed, 1)
            prog["loss"].append([step, round(lv, 4)])
            if len(prog["loss"]) > 3000:
                prog["loss"] = prog["loss"][::2]
            prog.update(step=step, tokens=step * tps, elapsed=elapsed, speed=round(speed), eta=round(eta), updated=time.time())
            print(f"{step}/{total}歩  誤差 {lv:.3f}  {speed:,.0f}トークン/秒  残り約{eta / 3600:.1f}時間", flush=True)
            if step % 100 == 0:
                save_json(prog_path, prog)
        if time.time() - last_eval >= args.eval_min * 60 or step == total:
            checkpoint("育ち終わり" if step == total else "")
            last_eval = time.time()
except KeyboardInterrupt:
    print("\n止めます。ここまでを保存しています…")
    checkpoint("一時停止")
    print("同じコマンドをもう一度打つと、続きから再開します。")
except torch.cuda.OutOfMemoryError:
    raise SystemExit(f"GPUのメモリが足りません。--batch {max(1, args.batch // 2)} --accum {args.accum * 2} を付けて、もう一度試してください。")
else:
    print("育ち終わりました。python talk.py --run", run, "で話しかけてみてください。")
