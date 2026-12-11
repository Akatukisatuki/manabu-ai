"""mlc_llm の CLI を、サーバー機能（C++ ライブラリが必要な部分）を読み込まずに動かす。

重みの変換（convert_weight）はサーバー機能を使わないため、その部分を空の
モジュールに置き換えてから `python -m mlc_llm` と同じように実行する。
"""
import runpy
import sys
import types

import tvm  # noqa: F401  先に読み込んでおく（mlc_llm が同じ関数を上書き登録するため）
import tvm.runtime.disco  # noqa: F401

serve = types.ModuleType("mlc_llm.serve")
serve.__path__ = []


class _Unavailable:  # 変換では使わない
    def __init__(self, *args, **kwargs):
        raise RuntimeError("mlc_llm.serve is not available in this build")


serve.AsyncMLCEngine = _Unavailable
serve.MLCEngine = _Unavailable
sys.modules["mlc_llm.serve"] = serve

# 機器の確認は別プロセスで mlc_llm を読み込み直すため、ここでは同じプロセス内で確かめる
from mlc_llm.support import auto_device  # noqa: E402

auto_device._device_exists = lambda device: bool(device.exist)

sys.argv = ["mlc_llm"] + sys.argv[1:]
runpy.run_module("mlc_llm", run_name="__main__", alter_sys=True)
