"""育てたAIに、文章の続きを書かせてみる。
この段階のAIは「会話」ではなく「書き出しの続きを書く」ことしか知りません。
例：「昔々、ある村に」と入れると、その続きを考えて書きます。

  python talk.py --run mame
"""
import argparse
import json
import os

import sentencepiece as spm
import torch

from model import GPT, Config

ap = argparse.ArgumentParser()
ap.add_argument("--run", default="mame")
ap.add_argument("--data", default="data")
ap.add_argument("--len", type=int, default=150, help="書かせる長さ（トークン）")
ap.add_argument("--temp", type=float, default=0.8, help="大きいほど自由に、小さいほど堅実に書く")
args = ap.parse_args()
dev = "cuda" if torch.cuda.is_available() else "cpu"
ck = torch.load(os.path.join("runs", args.run, "ckpt.pt"), map_location=dev)
model = GPT(Config(**ck["cfg"])).to(dev).eval()
model.load_state_dict(ck["model"])
sp = spm.SentencePieceProcessor(model_file=os.path.join(args.data, "tok.model"))
NL = json.load(open(os.path.join(args.data, "meta.json"), encoding="utf-8")).get("nl", "<n>")
print(f"{args.run}（{ck['step']}歩まで育ったAI）。書き出しを入れてください。終わるときは Ctrl+C。")
while True:
    try:
        p = input("\n書き出し> ").strip()
    except (KeyboardInterrupt, EOFError):
        print()
        break
    if not p:
        continue
    ids = torch.tensor([sp.encode(p.replace("\n", NL))], device=dev)
    with torch.autocast("cuda", dtype=torch.bfloat16, enabled=dev == "cuda"):
        out = model.generate(ids, args.len, temperature=args.temp, top_k=50, stop=sp.eos_id())
    print(p + sp.decode(out[0, ids.shape[1]:].tolist()).replace(NL, "\n"))
