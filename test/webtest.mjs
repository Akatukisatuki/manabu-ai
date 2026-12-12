// GitHub Actions で試験ページを開き、記録を test-out/ に保存する
import { chromium } from "playwright";
import fs from "node:fs";
const cfg = JSON.parse(fs.readFileSync("test/webtest.json", "utf8"));
fs.mkdirSync("test-out", { recursive: true });
const BASE = ["--enable-unsafe-webgpu", "--enable-features=Vulkan", "--use-vulkan=swiftshader", "--use-webgpu-adapter=swiftshader", "--disable-vulkan-surface"];
for (const c of cfg.cases) {
  const b = await chromium.launch({ args: [...BASE, ...(c.args || [])] });
  const name = `${c.lib ? "wl" + c.lib + "-" : ""}${c.model}${c.hf ? "-custom" : ""}${c.worker ? "-worker" : ""}${c.nosub ? "-nosub" : ""}${c.pcs ? "-pcs" + c.pcs : ""}${c.args ? "-" + c.args.join("").replace(/[^a-z]/g, "").slice(0, 20) : ""}`;
  const lines = [];
  const p = await b.newPage();
  p.on("console", (m) => { const t = m.text(); if (lines.length < 400) { lines.push(`${m.type()}: ${t}`); console.log(name, t.slice(0, 300)); } });
  p.on("pageerror", (e) => lines.push("pageerror: " + e.stack));
  await p.goto(`http://localhost:8000/test/webtest.html?model=${encodeURIComponent(c.model)}&worker=${c.worker ? 1 : 0}&tokens=${cfg.tokens || 12}&quick=${cfg.quick ? 1 : 0}&nosub=${c.nosub ? 1 : 0}${c.pcs ? "&pcs=" + c.pcs : ""}${c.hf ? "&hf=" + encodeURIComponent(c.hf) + "&mlib=" + encodeURIComponent(c.mlib) : ""}${cfg.temp !== undefined ? "&temp=" + cfg.temp : ""}${c.lib ? "&lib=" + encodeURIComponent("./wl-" + c.lib + ".js") : ""}`);
  try { await p.waitForFunction(() => document.getElementById("out").textContent.includes("DONE"), null, { timeout: (cfg.minutes || 25) * 60000 }); }
  catch { lines.push("TIMEOUT"); }
  fs.writeFileSync(`test-out/${name}.log`, lines.join("\n") + "\n");
  await p.close();
  await b.close();
}
