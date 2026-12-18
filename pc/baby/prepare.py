"""AIに読ませる文章を用意する。
日本語 Wikipedia をダウンロードし、言葉を区切る辞書（SentencePiece）を作って、
文章をAIが読める数字の列（data/train.bin, data/val.bin）にする。

  python prepare.py                       # 日本語 Wikipedia を使う（1〜2時間）
  python prepare.py --text-file 好きな文章.txt   # 自分で用意した文章で育てる（空行で区切った文章の集まり）
"""
import argparse
import json
import os
import random
import time
from multiprocessing import Pool

import numpy as np
import sentencepiece as spm

NL = "<n>"  # 改行の代わりに使う印

ap = argparse.ArgumentParser()
ap.add_argument("--out", default="data")
ap.add_argument("--text-file", help="Wikipedia の代わりに使う文章ファイル（UTF-8）")
ap.add_argument("--max-docs", type=int, default=0, help="使う記事の数の上限（0 は全部）")
ap.add_argument("--vocab", type=int, default=32000, help="辞書の単語数")
args = ap.parse_args()
os.makedirs(args.out, exist_ok=True)
corpus = os.path.join(args.out, "corpus.txt")
sample = os.path.join(args.out, "spm_sample.txt")
t0 = time.time()


def docs():
    if args.text_file:
        with open(args.text_file, encoding="utf-8") as f:
            for d in f.read().split("\n\n"):
                yield d
    else:
        from datasets import load_dataset
        print("日本語 Wikipedia をダウンロードしています（初回だけ。数GBあります）…")
        for r in load_dataset("wikimedia/wikipedia", "20231101.ja", split="train"):
            yield r["text"]


# 1) 文章を1行1記事にまとめ、辞書づくり用に一部の段落を取り分ける
random.seed(0)
n_docs = n_chars = n_sample = 0
with open(corpus, "w", encoding="utf-8") as fc, open(sample, "w", encoding="utf-8") as fs:
    for d in docs():
        d = d.strip()
        if len(d) < 50:
            continue
        paras = [p.strip() for p in d.split("\n") if p.strip()]
        fc.write(NL.join(paras) + "\n")
        n_docs += 1
        n_chars += len(d)
        for p in paras:
            if len(p) >= 10 and n_sample < 2_000_000 and random.random() < 0.08:
                fs.write(p + "\n")
                n_sample += 1
        if n_docs % 100000 == 0:
            print(f"  {n_docs:,}記事 / {n_chars / 1e8:.1f}億文字")
        if args.max_docs and n_docs >= args.max_docs:
            break
print(f"文章：{n_docs:,}記事、{n_chars / 1e8:.2f}億文字（{time.time() - t0:.0f}秒）")

# 2) 言葉を区切る辞書を作る
print("言葉を区切る辞書を作っています…")
spm.SentencePieceTrainer.train(
    input=sample, model_prefix=os.path.join(args.out, "tok"), vocab_size=args.vocab,
    model_type="unigram", character_coverage=0.9995, byte_fallback=True,
    user_defined_symbols=[NL], unk_id=0, bos_id=1, eos_id=2, pad_id=-1,
    input_sentence_size=2_000_000, shuffle_input_sentence=True, max_sentence_length=8192,
    num_threads=os.cpu_count() or 4, minloglevel=2,
)

# 3) 全部の文章を数字の列にする（CPUを全部使う）
_sp = None


def enc(lines):
    global _sp
    if _sp is None:
        _sp = spm.SentencePieceProcessor(model_file=os.path.join(args.out, "tok.model"))
    out = []
    for ids in _sp.encode([l.rstrip("\n") for l in lines]):
        out.append(np.array(ids + [_sp.eos_id()], dtype=np.uint16))
    return out


def chunks(n=2000):
    buf = []
    with open(corpus, encoding="utf-8") as f:
        for line in f:
            buf.append(line)
            if len(buf) == n:
                yield buf
                buf = []
    if buf:
        yield buf


print("文章を数字の列にしています…")
counts = {"train": 0, "val": 0}
paths = {k: os.path.join(args.out, f"{k}.bin") for k in counts}
files = {k: open(p, "wb") for k, p in paths.items()}
i = 0
with Pool(os.cpu_count() or 4) as pool:
    for arrs in pool.imap(enc, chunks(), chunksize=1):
        for a in arrs:
            k = "val" if i % 200 == 0 else "train"  # 200記事に1つは、成長を測るテスト用に取っておく
            files[k].write(a.tobytes())
            counts[k] += len(a)
            i += 1
        if i % 200000 < 2000:
            print(f"  {i:,}記事 / {counts['train'] / 1e8:.2f}億トークン")
for f in files.values():
    f.close()
meta = {"vocab": args.vocab, "docs": n_docs, "chars": n_chars, "tokens": counts,
        "chars_per_token": round(n_chars / max(1, counts["train"] + counts["val"]), 3), "nl": NL}
json.dump(meta, open(os.path.join(args.out, "meta.json"), "w"), ensure_ascii=False, indent=1)
os.remove(corpus)
print(f"できました：学習用 {counts['train'] / 1e8:.2f}億トークン、テスト用 {counts['val'] / 1e6:.1f}百万トークン（{(time.time() - t0) / 60:.0f}分）")
