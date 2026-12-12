# Hugging Face で GGUF の改造版を探し、Q4_K_M のファイル名と大きさを一覧にする
import json, sys
from huggingface_hub import HfApi
api = HfApi()
for q in sys.argv[1:]:
    print("##", q)
    for m in api.list_models(search=q, sort="downloads", limit=12):
        try:
            info = api.model_info(m.id, files_metadata=True)
        except Exception as e:
            print(" ", m.id, "ERR", type(e).__name__); continue
        files = [(s.rfilename, s.size) for s in info.siblings if s.rfilename.lower().endswith(".gguf") and ("q4_k_m" in s.rfilename.lower() or "q4_0" in s.rfilename.lower())]
        print(f"  {m.id} downloads={getattr(m,'downloads',None)} gated={getattr(info,'gated',None)} base={(info.card_data or {}).get('base_model') if info.card_data else None}")
        for f, sz in files: print(f"     {f} {sz}")
