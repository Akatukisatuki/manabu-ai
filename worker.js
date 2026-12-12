// AIの計算を画面とは別のスレッドで行うための小さなファイルです。
import { WebWorkerMLCEngineHandler } from "./vendor/web-llm.js";

// GPUが止まったときの理由を画面側に知らせる（進み具合の知らせに「[GPU]」を付けて送る）。
// ?nosub=1 のときは、端末によって不安定な GPU の subgroups 機能を使わない。
const NOSUB = new URLSearchParams(self.location.search).get("nosub") === "1";
const tell = (text) => self.postMessage({ kind: "initProgressCallback", content: { progress: 0, timeElapsed: 0, text: "[GPU] " + text } });
if (self.GPUAdapter) {
  const orig = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (desc) {
    if (NOSUB && desc?.requiredFeatures) desc = { ...desc, requiredFeatures: [...desc.requiredFeatures].filter((f) => f !== "subgroups") };
    const device = await orig.call(this, desc);
    let n = 0;
    device.lost.then((info) => tell(`lost (${info.reason}) ${info.message}`));
    device.addEventListener("uncapturederror", (ev) => { if (n++ < 3) tell(`error ${String(ev.error?.message || "").slice(0, 200)}`); });
    return device;
  };
}

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg) => handler.onmessage(msg);
