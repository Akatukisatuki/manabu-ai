"""GPU が使えるか、どれくらいの速さかを確かめる"""
import time
import torch

if not torch.cuda.is_available():
    raise SystemExit("PyTorch から GPU が見えません。setup.sh の出力にエラーがないか確かめてください。")
p = torch.cuda.get_device_properties(0)
print(f"GPU: {p.name} / メモリ {p.total_memory / 1024**3:.1f}GB / 世代 sm_{p.major}{p.minor}")
print(f"PyTorch {torch.__version__} / CUDA {torch.version.cuda} / bf16 {'使える' if torch.cuda.is_bf16_supported() else '使えない'}")
a = torch.randn(8192, 8192, device="cuda", dtype=torch.bfloat16)
b = torch.randn(8192, 8192, device="cuda", dtype=torch.bfloat16)
for _ in range(3):
    a @ b
torch.cuda.synchronize()
t = time.time()
n = 20
for _ in range(n):
    a @ b
torch.cuda.synchronize()
tf = 2 * 8192**3 * n / (time.time() - t) / 1e12
print(f"計算の速さ（bf16）: 約 {tf:.0f} TFLOPS")
print("OK: GPU は使えます。")
