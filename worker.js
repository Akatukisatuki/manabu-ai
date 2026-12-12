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

// ダウンロード中の量を1秒ごとに画面へ知らせる（「[NET] バイト数」）。
// WebLLM はファイル1つが終わるまで進み具合を出さず、最初のファイルは約190MBあるため。
let netBytes = 0, netSent = 0;
const origFetch = self.fetch.bind(self);
self.fetch = async (input, init) => {
  const res = await origFetch(input, init);
  const url = String(input?.url || input);
  if (!res.body || !/huggingface\.co|hf\.co/.test(url) || !/params_shard.*\.bin/.test(url)) return res;
  const counter = new TransformStream({
    transform(chunk, ctl) {
      netBytes += chunk.byteLength;
      const now = Date.now();
      if (now - netSent > 1000) { netSent = now; self.postMessage({ kind: "initProgressCallback", content: { progress: 0, timeElapsed: 0, text: "[NET] " + netBytes } }); }
      ctl.enqueue(chunk);
    },
  });
  return new Response(res.body.pipeThrough(counter), { status: res.status, statusText: res.statusText, headers: res.headers });
};
// WebLLM は cache.add() でダウンロードするので、AI本体のファイルだけ上の fetch を通して保存する
const origAdd = Cache.prototype.add;
Cache.prototype.add = async function (req) {
  const url = String(req?.url || req);
  if (!/params_shard.*\.bin/.test(url)) return origAdd.call(this, req);
  const res = await self.fetch(req);
  if (!res.ok) throw new TypeError(`download failed (${res.status}) ${url}`);
  await this.put(req, res);
};

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg) => handler.onmessage(msg);
