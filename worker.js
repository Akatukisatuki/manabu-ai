// AIの計算を画面とは別のスレッドで行うための小さなファイルです。
import { WebWorkerMLCEngineHandler } from "./vendor/web-llm.js";
const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg) => handler.onmessage(msg);
