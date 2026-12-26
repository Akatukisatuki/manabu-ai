#!/usr/bin/env bash
# PC（Windows の WSL2 / Ubuntu）で、AIを育てるための道具をそろえる
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v nvidia-smi >/dev/null 2>&1 || ! nvidia-smi >/dev/null 2>&1; then
  echo "GPUが見つかりません。Windows側で NVIDIA のドライバーを最新にしてから、Ubuntu を開き直してください。"
  exit 1
fi

echo "== 基本の道具を入れます（Linux のパスワードを聞かれたら入れてください）"
sudo apt-get update -y
sudo apt-get install -y git curl build-essential

if ! command -v uv >/dev/null 2>&1; then
  echo "== Python の管理ツール（uv）を入れます"
  curl -LsSf https://astral.sh/uv/install.sh | sh
fi
export PATH="$HOME/.local/bin:$PATH"

echo "== AI用の Python 環境を作ります（数分かかります）"
[ -d .venv ] || uv venv --python 3.12 .venv
# shellcheck disable=SC1091
. .venv/bin/activate
# RTX 50 シリーズ（Blackwell）は CUDA 12.8 以降の PyTorch が必要
uv pip install --index-url https://download.pytorch.org/whl/cu128 torch
uv pip install numpy sentencepiece datasets tqdm

echo "== GPU の動作を確かめます"
python check_gpu.py
echo
echo "準備ができました。次からは、Ubuntu を開いたら最初にこれを打ちます："
echo "  source ~/manabu-ai/pc/.venv/bin/activate"
