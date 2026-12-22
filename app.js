// あなたを学ぶAI —— スマホの中だけで動き、会話から使う人のことを学ぶAI。
// 通信するのは AI 本体のダウンロード（Hugging Face と GitHub の配布ファイル）だけです。
// 会話と学んだことは、この端末の中だけに保存します（ブラウザ版は localStorage、アプリ版はアプリ専用のファイル）。
import * as webllm from "./vendor/web-llm.js";

const MOCK = new URLSearchParams(location.search).has("mock"); // 画面確認用の仮のAI

/* ---------- 定数 ---------- */
const LINES = [
  { k: "basic", n: "基本", full: "基本情報", c: "var(--blue)", t: "#fff" },
  { k: "likes", n: "好み", full: "好きなこと・好み", c: "var(--red)", t: "#fff" },
  { k: "work", n: "仕事", full: "仕事・学び", c: "var(--green)", t: "#fff" },
  { k: "goals", n: "目標", full: "目標・関心", c: "var(--amber)", t: "#111" },
  { k: "style", n: "話し方", full: "話し方の好み", c: "var(--ink)", t: "var(--bg)" },
];
const LK = Object.fromEntries(LINES.map((l) => [l.k, l]));
// base: WebLLM のモデル名（q4f16_1 / q4f32_1 は端末に合わせて付ける）
// big: いちばん大きい重み（単語の表）のバイト数。GPUが一度に扱える量（maxStorageBufferBindingSize）を
//      超えると、読み込めても返事が文字化けするので、その端末では選択肢に出さない。
const MODELS = [
  { base: "Qwen3-1.7B", big: 155582464, name: "標準（Qwen3 1.7B）", note: "Alibaba（中国）製。日本語が自然で、賢さと速さのバランスがよいAIです。中国の政治の話題では偏りがあります。", think: true, sys: true },
  { base: "Qwen3-4B", big: 194478080, name: "高性能（Qwen3 4B）", note: "いちばん賢いAIですが、そのぶん重くなります。", think: true, sys: true },
  { base: "Hermes-3-Llama-3.2-3B", big: 197001216, name: "断られにくさ重視（Hermes 3）", note: "Nous Research（米国）製。指示に素直で断ることが少ないAIですが、日本語はぎこちなくなります。", think: false, sys: true },
  { base: "gemma-2-2b-jpn-it", big: 294912000, name: "日本語重視・軽め（Gemma 2 JPN）", note: "Google製の日本語向けAIです。言葉は自然ですが、事実の抽出はやや苦手です。", think: false, sys: false },
  { base: "Qwen2.5-1.5B-Instruct", big: 116686848, name: "標準・スマホ向け（Qwen2.5 1.5B）", note: "Alibaba（中国）製。単語の表が小さく、多くのスマホのGPUで正しく動きます。日本語もそこそこ自然です。", think: false, sys: true },
  { base: "Qwen3-0.6B", big: 77791232, name: "軽量（Qwen3 0.6B）", note: "いちばん軽くて速いAIです。そのぶん単純な受け答えになります。", think: true, sys: true },
];
// 自分たちで変換した改造版（Hugging Face に置いたもの）。HF_USER が空なら選択肢に出さない。
const HF_USER = "Akatukisatuki";
const QWEN3_ABL_READY = true; // Qwen3 4B 改造版（変換済み）
const LIB = "https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/v0_2_48/";
// 16ビット版（速い）と32ビット版（GPUの計算誤差に強い）の両方を用意している
const abl = (q, mb) => ({
  model: `https://huggingface.co/${HF_USER}/Qwen3-4B-abliterated-${q}-MLC`,
  model_id: `Qwen3-4B-abliterated-${q}-MLC`,
  model_lib: LIB + `Qwen3-4B-${q}-ctx4k_cs1k-webgpu.wasm`,
  vram_required_MB: mb,
  low_resource_required: false,
  overrides: { context_window_size: 4096 },
});
const CUSTOM = !(HF_USER && QWEN3_ABL_READY) ? [] : [abl("q4f16_1", 3431.59), abl("q4f32_1", 4327.71), {
  // 単語の表が128MBに収まる改造版（スマホ向け）
  model: `https://huggingface.co/${HF_USER}/Qwen2.5-1.5B-abliterated-q4f16_1-MLC`,
  model_id: "Qwen2.5-1.5B-abliterated-q4f16_1-MLC",
  model_lib: LIB + "Qwen2-1.5B-Instruct-q4f16_1-ctx4k_cs1k-webgpu.wasm",
  vram_required_MB: 1629.75,
  low_resource_required: true,
  overrides: { context_window_size: 4096 },
}];
const APP_CONFIG = { ...webllm.prebuiltAppConfig, model_list: [...webllm.prebuiltAppConfig.model_list, ...CUSTOM] };
if (CUSTOM.length) MODELS.splice(MODELS.findIndex((m) => m.base === "Qwen2.5-1.5B-Instruct"), 0, { base: "Qwen2.5-1.5B-abliterated", big: 116686848, fixedId: "Qwen2.5-1.5B-abliterated-q4f16_1-MLC", f16Only: true, name: "制限なし・スマホ向け（Qwen2.5 1.5B 改造版）", note: "「標準・スマホ向け（Qwen2.5 1.5B）」から「断る」性質を取り除き、さらに素直に答えるよう調整された改造版です（Gökdeniz Gülmez が公開した Josiefied を、このアプリ用に変換）。多くのスマホのGPUで正しく動きます。", think: false, sys: true });
if (CUSTOM.length) MODELS.splice(1, 0, { base: "Qwen3-4B-abliterated", big: 194478080, name: "制限なし（Qwen3 4B 改造版）", note: "「高性能（Qwen3 4B）」から「断る」性質を取り除いた改造版です（mlabonne が公開したものを、このアプリ用に変換）。ほとんどの話題に応じますが、少し賢さが落ちることがあります。", think: true, sys: true });

/* ---------- スマホアプリ（Android）で動いているとき ---------- */
// アプリ版では、AIを端末の中の llama-server（127.0.0.1）で動かす。GPUの128MBの上限がないので大きなAIも使える。
const NATIVE = typeof window.ManabuNative !== "undefined";
const NATIVE_MODELS = [
  { base: "qwen35-4b-abliterated", name: "制限なし 4B（Qwen3.5 4B 改造版）", size: 2707514688,
    url: "https://huggingface.co/mradermacher/Huihui-Qwen3.5-4B-abliterated-GGUF/resolve/main/Huihui-Qwen3.5-4B-abliterated.Q4_K_M.gguf",
    note: "Qwen3.5 4B から「断る」性質を取り除いた改造版です（huihui-ai 作、mradermacher が GGUF 化）。速さと賢さのバランスがよいAIです。", think: true, sys: true },
  { base: "qwen35-9b-abliterated", name: "制限なし 9B（Qwen3.5 9B 改造版）", size: 5627045248,
    url: "https://huggingface.co/mradermacher/Huihui-Qwen3.5-9B-abliterated-GGUF/resolve/main/Huihui-Qwen3.5-9B-abliterated.Q4_K_M.gguf",
    note: "Qwen3.5 9B の改造版です（huihui-ai 作、mradermacher が GGUF 化）。4Bより賢く日本語も自然ですが、返事は遅めで、メモリを多く使います。", think: true, sys: true },
  { base: "qwen3-swallow-8b-heretic", name: "日本語特化・制限なし 8B（Qwen3 Swallow 改造版）", size: 5027786144,
    url: "https://huggingface.co/mradermacher/Qwen3-Swallow-8B-RL-v0.2-heretic-i1-GGUF/resolve/main/Qwen3-Swallow-8B-RL-v0.2-heretic.i1-Q4_K_M.gguf",
    note: "東京科学大学（Swallow）が日本語を大量に追加学習した Qwen3 8B を、さらに「断る」性質を弱めた改造版です（sasa2000 作、mradermacher が GGUF 化）。日本語の自然さはいちばんです。返事は4Bより遅めです。", think: true, sys: true },
];
if (NATIVE) { MODELS.length = 0; MODELS.push(...NATIVE_MODELS.map((m) => ({ ...m, fixedId: m.base }))); }
const GREET = "こんにちは。話しながら、あなたのことを少しずつ覚えていきます。覚えたことは「路線図」タブに載り、いつでも直したり消したりできます。\nまずは、呼ばれたい名前や最近夢中になっていることを教えてください。";
const CHIPS = ["自己紹介をさせて", "私に質問して", "私について何を知ってる？", "もっと短く答えて"];

/* ---------- 小道具 ---------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// アプリ版では、記憶をアプリ専用のファイルに保存する（ブラウザの簡易保存より大きく、丈夫）。
// 前の版で簡易保存に入っていたものは、最初に読んだときにファイルへ移す。
const NB = typeof window.ManabuNative !== "undefined" && typeof window.ManabuNative.kvGet === "function";
const ls = {
  get(k, d) {
    try {
      if (NB) {
        const v = ManabuNative.kvGet(k);
        if (v != null && v !== "") return JSON.parse(v);
        const old = localStorage.getItem(k);
        if (!old) return d;
        ManabuNative.kvSet(k, old); try { localStorage.removeItem(k); } catch {}
        return JSON.parse(old);
      }
      const v = localStorage.getItem(k); return v ? JSON.parse(v) : d;
    } catch { return d; }
  },
  set(k, v) {
    try {
      const t = JSON.stringify(v);
      if (NB) { ManabuNative.kvSet(k, t); try { localStorage.removeItem(k); } catch {} } else localStorage.setItem(k, t);
    } catch {}
  },
};
const stripThink = (s) => s.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trimStart();
const newId = () => "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- 状態 ---------- */
let facts = ls.get("manabu.facts.v1", []);
let msgs = ls.get("manabu.chat.v1", []);
// 思い出（会話の要約）と、👍が付いた返事の例
let episodes = ls.get("manabu.mem.v1", []);
let liked = ls.get("manabu.liked.v1", []);
// 思い出は捨てずに、古いものから「月のまとめ」「年のまとめ」に畳む（consolidate）。下の上限は畳めなかったときの安全のため
const saveEpisodes = () => ls.set("manabu.mem.v1", episodes.slice(NB ? -1000 : -300));
const saveLiked = () => ls.set("manabu.liked.v1", liked.slice(-6));
let maxBind = Infinity; // GPUが一度に扱えるメモリの上限（バイト）
let engine = null, worker = null, loadedId = null, busy = false, f16 = true, gpuOk = null, gpuInfo = "", gpuLog = [], lostCount = 0;
// AIを片付けて、ワーカーごと終了してメモリを返す
async function dropEngine() {
  if (engine) { try { await engine.unload(); } catch {} }
  engine = null; loadedId = null;
  if (worker) { try { worker.terminate(); } catch {} worker = null; }
}
const fresh = new Set();
$("pause").checked = !!ls.get("manabu.paused", false);

const saveFacts = () => ls.set("manabu.facts.v1", facts);
// 学習用の会話記録（PCでAIを育てるときに使う）。1往復ずつ、評価（👍👎）と一緒に残す
let tlog = ls.get("manabu.tlog.v1", []);
const saveTlog = () => ls.set("manabu.tlog.v1", tlog.slice(-5000));
function syncTlog() {
  let changed = false;
  for (const m of msgs) {
    if (!m.tid) continue;
    const t = tlog.find((x) => x.id === m.tid);
    if (t && t.fb !== m.fb) { t.fb = m.fb; changed = true; }
  }
  if (changed) { saveTlog(); tlogUI(); }
}
const saveChat = () => { syncTlog(); ls.set("manabu.chat.v1", msgs.slice(NB ? -400 : -80).map((m) => ({ role: m.role, content: m.content, learned: m.learned, team: m.team, meson: m.meson, mesonAsk: m.mesonAsk, fb: m.fb, sum: m.sum, tid: m.tid, fbAuto: m.fbAuto || undefined, fbNote: m.fbAuto ? m.fbNote : undefined, fbRule: m.fbRule || undefined, fbOpp: m.fbOpp || undefined }))); };
const modelOf = (base) => MODELS.find((m) => m.base === base) || MODELS[0];
// 安定モード（32ビット）がオンなら、16ビットに対応したGPUでも32ビット版を使う
const useF16 = () => f16 && !ls.get("manabu.f32", false);
const modelId = (m) => m.fixedId || `${m.base}-${useF16() ? "q4f16_1" : "q4f32_1"}-MLC`;
const vramOf = (id) => APP_CONFIG.model_list.find((x) => x.model_id === id)?.vram_required_MB;

/* ---------- タブ ---------- */
function route() {
  const t = ["chat", "map", "settings"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "chat";
  for (const v of ["chat", "map", "settings"]) $("view-" + v).hidden = v !== t;
  document.querySelectorAll(".tabs a").forEach((a) => a.setAttribute("aria-selected", a.dataset.tab === t));
  if (t === "map") draw();
  if (t === "settings") storageInfo();
}
addEventListener("hashchange", route);

/* ---------- 路線図 ---------- */
const svg = $("map").querySelector("svg");
const byLine = (k) => facts.filter((f) => f.line === k).sort((a, b) => (a.at || 0) - (b.at || 0));
function draw() {
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !H) return;
  const nar = W < 520, top = nar ? 62 : 74, gap = (H - top - 16) / LINES.length, cw = nar ? 44 : 54, cx = 8;
  const ys = LINES.map((_, i) => top + gap * i + gap / 2);
  const y0 = ys[0] - 24, y1 = ys[ys.length - 1] + 24;
  let s = "";
  LINES.forEach((l, i) => {
    const y = ys[i], list = byLine(l.k), x0 = cx + cw;
    s += `<line x1="${x0}" y1="${y}" x2="${W - 10}" y2="${y}" stroke="${l.c}" stroke-width="${nar ? 6 : 8}" stroke-linecap="round" ${list.length ? "" : 'stroke-dasharray="2 14" opacity=".45"'}/>`;
    const pw = l.n.length * 14 + 20, px = x0 + 8;
    s += `<rect x="${px}" y="${y - 12}" width="${pw}" height="24" rx="12" fill="${l.c}"/><text x="${px + pw / 2}" y="${y + 5}" text-anchor="middle" font-size="13" font-weight="800" fill="${l.t}">${esc(l.n)}</text>`;
    const sx = px + pw + 22, step = nar ? 34 : 42, room = W - 10 - (nar ? 54 : 78) - sx, max = Math.max(1, Math.floor(room / step) + 1);
    if (!list.length) { s += `<text x="${sx}" y="${y + 5}" font-size="13" fill="var(--mute)" stroke="var(--bg)" stroke-width="8" paint-order="stroke" stroke-linejoin="round">未開通</text>`; return; }
    let shown = list, more = 0;
    if (list.length > max) { shown = list.slice(-(max - 1)); more = list.length - shown.length; }
    let x = sx;
    if (more) { s += `<circle cx="${x}" cy="${y}" r="11" fill="${l.c}"/><text x="${x}" y="${y + 4}" text-anchor="middle" font-size="11" font-weight="800" fill="${l.t}">+${more}</text>`; x += step; }
    for (const f of shown) {
      const lab = (f.short || f.text || "").slice(0, nar ? 6 : 9);
      s += `<g class="st${fresh.has(f.id) ? " new" : ""}" data-id="${esc(f.id)}" tabindex="0" role="button" aria-label="${esc(f.text)}"><title>${esc(f.text)}</title><circle cx="${x}" cy="${y}" r="7" fill="var(--bg)" stroke="var(--ink)" stroke-width="3"/><text x="${x + 4}" y="${y - 14}" transform="rotate(-40 ${x + 4} ${y - 14})" font-size="${nar ? 11 : 12.5}" fill="var(--ink)">${esc(lab)}</text></g>`;
      x += step;
    }
  });
  s += `<rect x="${cx}" y="${y0}" width="${cw}" height="${y1 - y0}" rx="${cw / 2}" fill="var(--bg)" stroke="var(--ink)" stroke-width="4"/>`;
  const mid = (y0 + y1) / 2;
  [..."あなた"].forEach((ch, i) => { s += `<text x="${cx + cw / 2}" y="${mid - 30 + i * 24}" text-anchor="middle" font-size="${nar ? 17 : 20}" font-weight="800" fill="var(--ink)">${ch}</text>`; });
  s += `<text x="${cx + cw / 2}" y="${mid + 60}" text-anchor="middle" font-size="13" font-weight="800" fill="var(--mute)">${facts.length}駅</text>`;
  svg.innerHTML = s;
}
const mapRO = new ResizeObserver(draw);
mapRO.observe(svg);
function jumpTo(id) {
  const li = document.querySelector(`li[data-id="${CSS.escape(id)}"]`);
  if (!li) return;
  li.scrollIntoView({ block: "center" });
  li.classList.remove("flash"); void li.offsetWidth; li.classList.add("flash");
}
svg.addEventListener("click", (e) => { const g = e.target.closest(".st"); if (g) jumpTo(g.dataset.id); });
svg.addEventListener("keydown", (e) => { const g = e.target.closest(".st"); if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); jumpTo(g.dataset.id); } });

/* ---------- 一覧 ---------- */
let editing = null;
function renderList() {
  $("cols").innerHTML = LINES.map((l) => {
    const list = byLine(l.k);
    const items = list.length ? list.map((f) => editing === f.id
      ? `<li data-id="${esc(f.id)}"><input data-edit="${esc(f.id)}" value="${esc(f.text)}" maxlength="200" aria-label="内容を編集"><span class="acts"><button type="button" data-save="${esc(f.id)}">保存</button><button type="button" data-cancel="1">やめる</button></span></li>`
      : `<li data-id="${esc(f.id)}"><span>${esc(f.text)}</span><span class="acts"><button type="button" data-ed="${esc(f.id)}">編集</button><button type="button" data-del="${esc(f.id)}">削除</button></span></li>`).join("")
      : '<li class="empty">まだありません</li>';
    return `<div class="col" style="--c:${l.c}"><h3><span class="dot" style="background:${l.c}"></span>${esc(l.full)}<small>${list.length}</small></h3><ul>${items}</ul></div>`;
  }).join("");
  $("count").textContent = facts.length ? `${facts.length}件のことを学んでいます。駅を押すと下の一覧へ移動します。` : "まだ何も学んでいません。会話するか、下の欄から追加してください。";
  const inp = document.querySelector("[data-edit]");
  if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
}
function renderAll() { draw(); renderList(); }
$("addline").innerHTML = LINES.map((l) => `<option value="${l.k}">${esc(l.full)}</option>`).join("");
$("cols").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.ed) { editing = b.dataset.ed; renderList(); }
  else if (b.dataset.cancel) { editing = null; renderList(); }
  else if (b.dataset.save) saveEdit(b.dataset.save);
  else if (b.dataset.del) { facts = facts.filter((f) => f.id !== b.dataset.del); saveFacts(); renderAll(); }
});
$("cols").addEventListener("keydown", (e) => {
  const id = e.target.dataset?.edit;
  if (!id) return;
  if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); saveEdit(id); }
  if (e.key === "Escape") { editing = null; renderList(); }
});
function saveEdit(id) {
  const v = document.querySelector(`[data-edit="${CSS.escape(id)}"]`)?.value.trim();
  editing = null;
  const f = facts.find((x) => x.id === id);
  if (f && v) { f.text = v; f.short = v.slice(0, 9); saveFacts(); }
  renderAll();
}
function addFact({ line, text, short, src }) {
  const id = newId();
  facts.push({ id, line, text, short: short || text.slice(0, 9), at: Date.now(), src: src || "ai" });
  fresh.add(id); setTimeout(() => fresh.delete(id), 8000);
  saveFacts();
}
$("addform").addEventListener("submit", (e) => {
  e.preventDefault();
  const t = $("addtext").value.trim();
  if (!t) return;
  $("addtext").value = "";
  addFact({ line: $("addline").value, text: t.slice(0, 120), src: "manual" });
  renderAll();
});

/* ---------- 会話の表示 ---------- */
function renderChat() {
  let h = `<div class="msg assistant">${esc(GREET)}</div>`;
  msgs.forEach((m, i) => {
    h += `<div class="msg ${m.role}" data-i="${i}">${esc(m.content || m.stage || "考えています…")}</div>`;
    if (m.meson && m.content) h += mesonLogHTML(m.meson);
    if (m.team && m.content) h += `<details class="team"><summary>チームで相談しました${m.team.ok ? "（見直し：問題なし）" : ""}</summary><p><b>下書き役</b>${esc(m.team.draft)}</p><p><b>見直し役</b>${esc(m.team.review)}</p></details>`;
    if (m.learned?.length) h += `<div class="learned">${m.learned.map((k) => `<span class="dot" style="background:${LK[k]?.c || "var(--mute)"}"></span>`).join("")}${m.learned.length}件を学びました</div>`;
    if (m.learning) h += `<div class="learned">${m.learning === "mem" ? "思い出を整理中…" : "学習中…"}</div>`;
    if (m.role === "assistant" && m.content && !(busy && i === msgs.length - 1)) {
      h += `<div class="fb" data-i="${i}"><button type="button" data-fb="up" aria-pressed="${m.fb === "up"}" aria-label="よい返事">👍</button><button type="button" data-fb="down" aria-pressed="${m.fb === "down"}" aria-label="よくない返事">👎</button>${m.fbNote ? `<span>${esc(m.fbNote)}</span>` : ""}${m.fbAuto ? `<button type="button" class="undo" data-undo="1">取り消す</button>` : ""}</div>`;
      if (fbOpen === i) h += `<div class="fbwhy" data-i="${i}">${FB_REASONS.map((r) => `<button type="button" class="chip" data-why="${esc(r.k)}">${esc(r.k)}</button>`).join("")}<button type="button" class="chip" data-why="その他">その他</button>${fbOther ? `<form class="fbother"><input maxlength="120" placeholder="どこが嫌だった？（例：絵文字が多い）"><button class="btn" type="submit">伝える</button></form>` : ""}</div>`;
    }
  });
  $("log").innerHTML = h;
  $("log").scrollTop = $("log").scrollHeight;
  $("chips").innerHTML = engine && msgs.length < 2 ? CHIPS.map((c) => `<button class="chip" type="button">${esc(c)}</button>`).join("") : "";
  $("send").disabled = busy || !engine;
  $("setup").hidden = !!engine;
}
function setState(t, ok) { $("engineState").textContent = t; $("engineState").classList.toggle("ok", !!ok); }

/* ---------- AI本体 ---------- */
const usableModels = () => { const l = MODELS.filter((m) => !(m.f16Only && !f16) && !(m.big > maxBind)); return l.length ? l : MODELS.slice(-1); };
function fillModelSelects() {
  const opts = usableModels().map((m) => {
    const mb = m.size ? m.size / 1048576 : vramOf(modelId(m));
    return `<option value="${m.base}">${esc(m.name)}${mb ? `（目安 ${(mb / 1024).toFixed(1)}GB）` : ""}</option>`;
  }).join("");
  $("modelSel").innerHTML = opts;
  $("modelSel2").innerHTML = opts;
  const list = usableModels();
  let cur = ls.get("manabu.model", list[0].base);
  if (!list.some((m) => m.base === cur)) cur = list[0].base;
  $("modelSel").value = cur; $("modelSel2").value = cur;
  const hidden = MODELS.length - list.length;
  $("gpuLimitNote").hidden = !hidden;
  $("gpuLimitNote").textContent = hidden ? `この端末のGPUは一度に扱えるメモリが${Math.round(maxBind / 1048576)}MBまでのため、正しく動かないAI ${hidden}個を選択肢から外しています（${MODELS.filter((m) => !list.includes(m)).map((m) => m.name.replace(/（.*/, "")).join("・")}）。` : "";
  modelHint();
}
function modelHint() { $("modelHint").textContent = modelOf($("modelSel").value).note; }
$("modelSel").addEventListener("change", modelHint);

async function checkGPU() {
  if (NATIVE) { gpuOk = true; gpuInfo = "CPU（アプリ版）"; return true; }
  if (MOCK) { gpuOk = true; maxBind = Number(new URLSearchParams(location.search).get("maxbind")) || Infinity; return true; }
  try {
    if (!navigator.gpu) throw 0;
    const a = await navigator.gpu.requestAdapter();
    if (!a) throw 0;
    f16 = a.features.has("shader-f16");
    maxBind = a.limits.maxStorageBufferBindingSize || Infinity;
    const i = a.info || {};
    gpuInfo = [i.vendor, i.architecture, i.device].filter(Boolean).join(" ") + (a.features.has("subgroups") ? " +subgroups" : "");
    gpuOk = true;
  } catch { gpuOk = false; }
  return gpuOk;
}

async function loadModel(base) {
  if (busy) return;
  const m = modelOf(base), id = modelId(m);
  busy = true;
  $("loadBtn").disabled = true; $("switchModel").disabled = true;
  $("prog").hidden = false; $("progBar").style.width = "0%";
  setState("AIを準備中…");
  try { await navigator.storage?.persist?.(); } catch {}
  progAt = Date.now(); progStage = "AIの設定とGPUの確認";
  $("progText").textContent = "AIの設定とGPUを確認しています…";
  const stall = setInterval(() => {
    if (Date.now() - progAt > 90000) $("progText").textContent = `「${progStage}」のところで1分半以上止まっています。Chromeを完全に閉じて（最近使ったアプリの一覧から上にスワイプ）、開き直してからもう一度お試しください。`;
  }, 5000);
  try {
    await dropEngine(); renderChat();
    if (NATIVE) {
      engine = await nativeLoad(m);
    } else if (MOCK) {
      for (let p = 0; p <= 1; p += 0.25) { progress({ progress: p, text: "仮のAIを準備中" }); await new Promise((r) => setTimeout(r, 120)); }
      engine = mockEngine();
    } else {
      gpuLog = [];
      const nosub = ls.get("manabu.nosub", false);
      worker = new Worker(new URL(`./worker.js${nosub ? "?nosub=1" : ""}`, import.meta.url), { type: "module" });
      engine = await webllm.CreateWebWorkerMLCEngine(
        worker,
        id,
        { initProgressCallback: progress, appConfig: APP_CONFIG },
      );
    }
    loadedId = id;
    ls.set("manabu.model", m.base);
    ls.set("manabu.ready", m.base);
    setState(`${m.name}で動作中`, true); if (NATIVE) mesonBUI();
    $("modelNow").textContent = `いまは「${m.name}」（${id}）を使っています。`;
  } catch (e) {
    await dropEngine();
    const msg = String(e?.message || e);
    setState("AIを準備できませんでした");
    $("progText").textContent = /memory|OOM|allocat|buffer|device.*lost/i.test(msg)
      ? `このAIはこの端末では読み込めませんでした（メモリかGPUの上限）。別のAIを選んでください。（${msg.slice(0, 120)}）`
      : /fetch|network|Failed to load|NetworkError/i.test(msg)
        ? "ダウンロードに失敗しました。通信状態を確認して、もう一度お試しください。"
        : "読み込みに失敗しました：" + msg.slice(0, 160);
  } finally {
    clearInterval(stall);
    busy = false;
    $("loadBtn").disabled = false; $("switchModel").disabled = false;
    if (engine) $("prog").hidden = true;
    renderChat();
  }
}
// アプリ版：ダウンロード → llama-server の起動 → OpenAI 互換の API で会話
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nstat = () => JSON.parse(ManabuNative.status());
async function nativeLoad(m) {
  if (!ManabuNative.hasModel(m.base)) {
    const st = nstat();
    if (st.freeBytes && st.freeBytes < m.size * 1.05) throw new Error(`空き容量が足りません（あと${((m.size * 1.05 - st.freeBytes) / 1024 ** 3).toFixed(1)}GB必要）`);
    ManabuNative.download(m.base, m.url, m.size);
    await sleep(500);
    for (;;) {
      const d = nstat().download;
      if (d.id === m.base && d.state === "done") break;
      if (d.state === "error") throw new Error("ダウンロードに失敗しました：" + d.error);
      if (d.state === "running" && d.id !== m.base) throw new Error("別のAIをダウンロード中です");
      const total = d.total || m.size;
      progress({ progress: d.done / total, text: `${Math.round(d.done / 1048576)}MB fetched` });
      await sleep(700);
    }
  }
  ManabuNative.start(m.base);
  const t0 = Date.now();
  for (;;) {
    await sleep(600);
    const s = nstat().server;
    if (s.state === "ready" && s.id === m.base) break;
    if (s.state === "error") throw new Error("AIを起動できませんでした：" + s.error);
    progress({ progress: Math.min(0.95, (Date.now() - t0) / 30000), text: "Loading model from cache" });
  }
  progress({ progress: 1, text: "Finish" });
  return nativeEngine();
}
const ZH_ONLY = [..."们这么说话吗呢吧没还过对给让为个聊们题问请谢东车见两样"].filter((c, i, a) => a.indexOf(c) === i);
// 通信はアプリ側（ManabuNative.chatStart）に任せ、届いた分を __nchat で受け取る
const nchats = new Map();
window.__nchat = (id, kind, data) => nchats.get(id)?.(kind, data);
function nativeEngine() {
  let cur = null;
  return {
    async unload() { if (cur) ManabuNative.chatAbort(cur); },
    interruptGenerate() { if (cur) ManabuNative.chatAbort(cur); },
    chat: { completions: { async create(req) {
      const body = { messages: req.messages, temperature: req.temperature ?? 0.7, max_tokens: req.max_tokens, stream: !!req.stream,
        // Qwen の推奨値。候補を絞ると、中国語の字が紛れ込みにくくなる
        top_p: 0.8, top_k: 20, min_p: 0,
        // 日本語では使わない中国語（簡体字）の字を出にくくする
        logit_bias: ZH_ONLY.map((c) => [c, -8]) };
      if (req.extra_body && "enable_thinking" in req.extra_body) body.chat_template_kwargs = { enable_thinking: req.extra_body.enable_thinking };
      if (req.response_format) {
        let sc = req.response_format.schema;
        while (typeof sc === "string") sc = JSON.parse(sc);
        body.response_format = sc ? { type: "json_schema", json_schema: { name: "facts", schema: sc } } : { type: "json_object" };
      }
      // 届いたものを順番に取り出せる入れ物
      const q = [], waiters = [];
      const push = (x) => { const w = waiters.shift(); if (w) w(x); else q.push(x); };
      const next = () => q.length ? Promise.resolve(q.shift()) : new Promise((r) => waiters.push(r));
      const id = ManabuNative.chatStart(JSON.stringify(body), !!req.stream);
      cur = id;
      nchats.set(id, (kind, data) => push({ kind, data }));
      const finish = () => { nchats.delete(id); if (cur === id) cur = null; };
      if (!req.stream) {
        let out = null;
        for (;;) {
          const x = await next();
          if (x.kind === "data") out = JSON.parse(x.data);
          else if (x.kind === "error") { finish(); throw new Error("AIの応答エラー: " + x.data); }
          else { finish(); return out; }
        }
      }
      return (async function* () {
        try {
          for (;;) {
            const x = await next();
            if (x.kind === "data") { try { yield JSON.parse(x.data); } catch {} }
            else if (x.kind === "error") throw new Error("AIの応答エラー: " + x.data);
            else return;
          }
        } finally { finish(); }
      })();
    } } },
  };
}

// 読み込みがどこで止まったか分かるように、最後に進んだ時刻と段階を覚えておく
let progAt = 0, progStage = "";
function progress(r) {
  if (String(r.text || "").startsWith("[GPU]")) { gpuLog.push(r.text.slice(6)); gpuLog = gpuLog.slice(-4); return; }
  if (String(r.text || "").startsWith("[NET]")) {
    // ファイルの途中でも、実際に届いた量を見せる
    progAt = Date.now(); progStage = "ダウンロード";
    $("progText").textContent = `ダウンロード中… ${Math.round(Number(r.text.slice(6)) / 1048576)}MB 受信`;
    return;
  }
  progAt = Date.now();
  const p = Math.max(0, Math.min(1, r.progress || 0));
  $("progBar").style.width = (p * 100).toFixed(1) + "%";
  const t = String(r.text || "");
  const m = t.match(/(\d+)MB fetched/);
  progStage = m ? "ダウンロード" : /Loading model from cache/i.test(t) ? "端末からの読み込み" : /Start to fetch/i.test(t) ? "ダウンロードの開始" : /shader/i.test(t) ? "GPUの準備" : "準備";
  $("progText").textContent = m ? `ダウンロード中… ${m[1]}MB（${Math.round(p * 100)}%）` : /Loading model from cache/i.test(t) ? `端末からAIを読み込み中…（${Math.round(p * 100)}%）` : /Start to fetch/i.test(t) ? "ダウンロードを始めています…（最初の区切りまで少しかかります）" : /shader/i.test(t) ? `GPUの準備中…（${Math.round(p * 100)}%）` : `準備中…（${Math.round(p * 100)}%）`;
}
$("loadBtn").addEventListener("click", () => loadModel($("modelSel").value));
$("switchModel").addEventListener("click", () => { $("modelSel").value = $("modelSel2").value; location.hash = "#chat"; loadModel($("modelSel2").value); });
$("delModel").addEventListener("click", async () => {
  const m = modelOf($("modelSel2").value), id = modelId(m);
  if (loadedId === id && engine) { await dropEngine(); setState("AI未準備"); renderChat(); }
  if (NATIVE) { const ok = ManabuNative.deleteModel(m.base); $("modelNow").textContent = ok ? `「${m.name}」のダウンロード済みデータを削除しました。` : "削除するデータはありませんでした。"; if (ls.get("manabu.ready", "") === m.base) ls.set("manabu.ready", ""); storageInfo(); return; }
  try { await webllm.deleteModelAllInfoInCache(id, APP_CONFIG); $("modelNow").textContent = `「${m.name}」のダウンロード済みデータを削除しました。`; } catch { $("modelNow").textContent = "削除できませんでした。"; }
  if (ls.get("manabu.ready", "") === m.base) ls.set("manabu.ready", "");
  storageInfo();
});
async function storageInfo() {
  try {
    const e = await navigator.storage.estimate();
    const persisted = await navigator.storage.persisted?.();
    $("storageInfo").textContent = `この端末で使用中：約${(e.usage / 1024 ** 3).toFixed(2)}GB` + (persisted ? "（自動では消されない設定です）" : "");
  } catch { $("storageInfo").textContent = ""; }
}

/* ---------- 会話と学習 ---------- */
/* ---------- 返事の評価（👍👎）と思い出 ---------- */
let fbOpen = -1, fbOther = false;
// 👎 の理由 → 「話し方」に入れるルール。opp は反対のルール（入れるときに消す）
const FB_REASONS = [
  { k: "長すぎる", t: "返事は短めにまとめる", opp: "返事はもう少し詳しくする" },
  { k: "短すぎる", t: "返事はもう少し詳しくする", opp: "返事は短めにまとめる" },
  { k: "かたい", t: "くだけた、親しみやすい口調で話す", opp: "丁寧な言葉づかいで話す" },
  { k: "なれなれしい", t: "丁寧な言葉づかいで話す", opp: "くだけた、親しみやすい口調で話す" },
  { k: "日本語が不自然", t: "自然でシンプルな日本語で話す" },
  { k: "話がずれている", t: "質問の意図をよく確かめてから答える" },
];
// 入れたルールと、消した反対のルールを返す（自動評価の取り消し用）
function addStyleRule(text, opp) {
  const removedOpp = !!opp && facts.some((f) => f.line === "style" && f.text === opp);
  if (opp) facts = facts.filter((f) => !(f.line === "style" && f.text === opp));
  const added = !facts.some((f) => f.line === "style" && f.text === text);
  if (added) addFact({ line: "style", text, short: text.slice(0, 9), src: "feedback" });
  saveFacts(); renderAll();
  return { added, removedOpp };
}

/* ---------- 反応からの自動評価（セミオート） ---------- */
// 短い反応の言葉から、直前の返事への評価を読み取る。AIを使わないので一瞬で終わる
const REACT_RULES = [
  { k: "長すぎる", re: /長(すぎ|ス|い[よなねっ！!。…w]|いって|い$|ぇ|ー)|長文|もっと短く|短くして|短めに|簡潔に|要点だけ|[1-3一二三]行で/ },
  { k: "短すぎる", re: /短(すぎ|い[よなね！!。]|い$)|もっと詳しく|詳しく(教えて|して|説明)|それだけ[？?]/ },
  { k: "なれなれしい", re: /なれなれし|馴れ馴れし|敬語で|丁寧に(話|して)/ },
  { k: "かたい", re: /(硬|堅)(い|すぎ)|かた(い[よなね！!。…]|い$|すぎ|っ苦し|苦し)|敬語(やめ|いらな|なし|じゃなく)|タメ口|ため口|もっと(気軽|フランク|砕け|くだけ|ゆるく)/ },
  { k: "日本語が不自然", re: /日本語(が|おかし|変|へん)|意味(が)?(わか|分か)らな|変な(日本語|言葉)|何語/ },
  { k: "話がずれている", re: /そう(じゃ|では)な(くて|いよ|いって)|聞いてな|話(が)?(ずれ|ズレ|違)|質問に答えて|そういうこと(じゃ|では)な/ },
];
const REACT_BAD = /微妙|イマイチ|いまいち|つまらな|ちがう|違うよ|違う$|ダメだ|だめだ|わかってな|分かってな/;
const REACT_GOOD = /ありが[とと]|あざす|サンキュ|助か(る|った)|いいね|いいじゃん|最高|すご(い|っ)|わかりやすい|分かりやすい|それそれ|完璧|さすが|天才|うれし|嬉し|好き[!！♪]|^(笑|ｗ+|w+|草|ナイス)/;
function detectReaction(text) {
  const t = text.trim();
  if (!t || t.length > 50) return null; // 長い発言は反応ではなく、新しい話とみなす
  for (const r of REACT_RULES) if (r.re.test(t)) return { mood: "bad", reason: r.k };
  if (REACT_BAD.test(t)) return { mood: "bad", reason: "" };
  if (REACT_GOOD.test(t)) return { mood: "good", reason: "" };
  return null;
}
// i 番目の返事に、自動で評価を付ける。手で評価した返事は上書きしない
function autoFeedback(i, mood, reason) {
  const m = msgs[i];
  if (!m || m.role !== "assistant" || !ls.get("manabu.autofb", true) || $("pause").checked) return false;
  if (m.fb && !m.fbAuto) return false;
  if (m.fbAuto) undoAuto(m);
  m.fbAuto = true;
  if (mood === "good") {
    const prevU = [...msgs.slice(0, i)].reverse().find((x) => x.role === "user")?.content || "";
    m.fb = "up"; liked.push({ u: prevU.slice(0, 150), a: m.content.slice(0, 200), at: Date.now() }); saveLiked();
    m.fbNote = "自動：喜んでもらえたので、この感じの返事を参考にします";
  } else {
    m.fb = "down";
    const before = m.content.slice(0, 200);
    if (liked.some((x) => x.a === before)) { liked = liked.filter((x) => x.a !== before); saveLiked(); }
    const r = FB_REASONS.find((x) => x.k === reason);
    if (r) {
      const res = addStyleRule(r.t, r.opp);
      m.fbRule = res.added ? r.t : ""; m.fbOpp = res.removedOpp ? r.opp : "";
      m.fbNote = `自動：「${r.k}」と受け取り、「${r.t}」を話し方に加えました`;
    } else {
      fbOpen = i; fbOther = false;
      m.fbNote = "自動：いまいちだったようです。理由を選ぶと話し方に反映します";
    }
  }
  saveChat();
  return true;
}
function undoAuto(m) {
  if (m.fb === "up") { liked = liked.filter((x) => x.a !== m.content.slice(0, 200)); saveLiked(); }
  if (m.fbRule) facts = facts.filter((f) => !(f.line === "style" && f.text === m.fbRule && f.src === "feedback"));
  if (m.fbOpp && !facts.some((f) => f.line === "style" && f.text === m.fbOpp)) addFact({ line: "style", text: m.fbOpp, short: m.fbOpp.slice(0, 9), src: "feedback" });
  if (m.fbRule || m.fbOpp) { saveFacts(); renderAll(); }
  m.fb = undefined; m.fbAuto = false; m.fbRule = ""; m.fbOpp = ""; m.fbNote = ""; fbOpen = -1;
}
$("log").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const box = b.closest("[data-i]"), i = Number(box?.dataset.i);
  const m = msgs[i];
  if (!m) return;
  if (b.dataset.undo) { undoAuto(m); saveChat(); renderChat(); return; }
  if (b.dataset.fb || b.dataset.why) m.fbAuto = false;
  if (b.dataset.fb === "up") {
    const prevU = [...msgs.slice(0, i)].reverse().find((x) => x.role === "user")?.content || "";
    if (m.fb === "up") { m.fb = undefined; liked = liked.filter((x) => x.a !== m.content.slice(0, 200)); m.fbNote = ""; }
    else { m.fb = "up"; liked.push({ u: prevU.slice(0, 150), a: m.content.slice(0, 200), at: Date.now() }); m.fbNote = "この感じの返事を参考にします"; }
    saveLiked(); fbOpen = -1; saveChat(); renderChat();
  } else if (b.dataset.fb === "down") {
    if (m.fb === "down") { m.fb = undefined; fbOpen = -1; m.fbNote = ""; }
    else { m.fb = "down"; fbOpen = i; fbOther = false; m.fbNote = "どこが嫌でしたか？"; if (liked.some((x) => x.a === m.content.slice(0, 200))) { liked = liked.filter((x) => x.a !== m.content.slice(0, 200)); saveLiked(); } }
    saveChat(); renderChat();
  } else if (b.dataset.why) {
    if (b.dataset.why === "その他") { fbOther = true; renderChat(); $("log").querySelector(".fbother input")?.focus(); return; }
    const r = FB_REASONS.find((x) => x.k === b.dataset.why);
    addStyleRule(r.t, r.opp);
    m.fbNote = `「${r.t}」を話し方に加えました`; fbOpen = -1; saveChat(); renderChat();
  }
});
$("log").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target.closest(".fbother"), i = Number(f?.closest("[data-i]")?.dataset.i), m = msgs[i];
  const why = f?.querySelector("input")?.value.trim();
  if (!m || !why) return;
  fbOpen = -1; m.fbNote = "話し方のルールにしています…"; renderChat();
  let rule = "";
  try {
    if (engine) {
      const r = await engine.chat.completions.create({ messages: [{ role: "user", content: `ユーザーが、AIの返事について次の不満を伝えました。今後AIが守る「話し方のルール」を、日本語の短い一文（「〜する」の形、30文字以内）で1つだけ書いてください。ルールの文だけを出力してください。\n\nAIの返事: ${m.content.slice(0, 300)}\nユーザーの不満: ${why}` }], temperature: 0, max_tokens: 60, extra_body: { enable_thinking: false } });
      rule = stripThink(r.choices?.[0]?.message?.content || "").trim().split("\n")[0].replace(/^[「『"]|[」』"]$/g, "").slice(0, 60);
    }
  } catch {}
  if (!rule) rule = `次のことに気をつける：${why}`;
  addStyleRule(rule);
  m.fbNote = `「${rule}」を話し方に加えました`; saveChat(); renderChat();
});

// 会話から、いまの話に関係ありそうな思い出を選ぶ（2文字ずつの重なりで比べる）
const grams = (t) => { const g = new Set(), x = String(t).replace(/\s/g, ""); for (let i = 0; i < x.length - 1; i++) g.add(x.slice(i, i + 2)); return g; };
function memoryText(query) {
  if (!episodes.length) return "";
  const recent = episodes.filter((e) => !e.level).slice(-2);
  const q = grams(query);
  const scored = episodes.filter((e) => !recent.includes(e)).map((e) => { let n = 0; for (const g of grams(e.text)) if (q.has(g)) n++; return [n, e]; }).filter((x) => x[0] >= 3).sort((a, b) => b[0] - a[0]).slice(0, 3).map((x) => x[1]);
  return [...scored, ...recent].map((e) => `- ${memLabel(e)}: ${e.text}`).join("\n");
}
function likedText() {
  return liked.slice(-2).map((x) => `- 相手「${x.u}」→ あなた「${x.a}」`).join("\n");
}
// まだ要約していない会話が 4往復ぶんたまったら、思い出として要約して残す
async function summarize(m) {
  const todo = msgs.filter((x) => (x.role === "user" || x.role === "assistant") && x.content && !x.sum);
  if (todo.length < 8) return;
  const part = todo.slice(-14);
  const convo = part.map((x) => `${x.role === "user" ? "ユーザー" : "AI"}: ${x.content.slice(0, 300)}`).join("\n");
  const r = await engine.chat.completions.create(reqExtra(m, { messages: [{ role: "user", content: `次の会話を、あとで思い出せるように日本語の2〜3文で要約してください。話題、ユーザーについて分かったこと、決まったことや約束を中心に書きます。ユーザーは「ユーザー」、AIは「AI」と書きます。要約の文だけを出力してください。\n\n${convo}` }], temperature: 0.2, max_tokens: 220 }));
  const text = stripThink(r.choices?.[0]?.message?.content || "").trim().replace(/^要約[:：]\s*/, "").slice(0, 400);
  todo.forEach((x) => { x.sum = true; });
  if (text) { episodes.push({ id: newId(), at: Date.now(), text }); saveEpisodes(); renderMemories(); }
}
/* ---------- 思い出を畳む（月のまとめ → 年のまとめ） ---------- */
const monthKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const yearKey = (t) => String(new Date(t).getFullYear());
const memLabel = (e) => e.level === "year" ? `${e.key}年のまとめ` : e.level === "month" ? `${e.key.replace("-", "年").replace(/年0?/, "年")}月のまとめ` : (() => { const d = new Date(e.at); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; })();
const KEEP_DETAIL = 60, KEEP_MONTHS = 24;
// 1回の会話で畳むのは1つだけ（重くならないように）
async function consolidate(m) {
  const plan = (() => {
    const days = episodes.filter((e) => !e.level).sort((a, b) => a.at - b.at);
    const nowM = monthKey(Date.now());
    const oldDays = days.filter((e) => monthKey(e.at) !== nowM);
    if (days.length > KEEP_DETAIL && oldDays.length) {
      const key = monthKey(oldDays[0].at);
      return { level: "month", key, batch: oldDays.filter((e) => monthKey(e.at) === key).slice(0, 25) };
    }
    const months = episodes.filter((e) => e.level === "month").sort((a, b) => a.at - b.at);
    const nowY = yearKey(Date.now());
    const oldMonths = months.filter((e) => yearKey(e.at) !== nowY);
    if (months.length > KEEP_MONTHS && oldMonths.length) {
      const key = yearKey(oldMonths[0].at);
      return { level: "year", key, batch: oldMonths.filter((e) => yearKey(e.at) === key) };
    }
    return null;
  })();
  if (!plan || !plan.batch.length) return;
  const prev = episodes.find((e) => e.level === plan.level && e.key === plan.key);
  const label = memLabel({ level: plan.level, key: plan.key }).replace("のまとめ", "");
  let list = plan.batch.map((e) => `- ${e.text}`).join("\n");
  if (list.length > 3500) list = list.slice(0, 3500);
  const r = await engine.chat.completions.create(reqExtra(m, { messages: [{ role: "user", content: `次は、${label}のユーザーとAIの会話の思い出です。${prev ? `\n\nこれまでのまとめ:\n${prev.text}\n\n追加の思い出:` : ""}\n${list}\n\nこれらを1つにまとめて、${label}に話したこと・出来事・ユーザーについて分かったこと・約束を、日本語の4〜5文で書いてください。ユーザーは「ユーザー」、AIは「AI」と書きます。まとめの文だけを出力してください。` }], temperature: 0.2, max_tokens: 400 }));
  const text = stripThink(r.choices?.[0]?.message?.content || "").trim().replace(/^まとめ[:：]\s*/, "").slice(0, 700);
  if (!text) return;
  const ids = new Set(plan.batch.map((e) => e.id));
  const lastAt = Math.max(...plan.batch.map((e) => e.at), prev?.at || 0);
  episodes = episodes.filter((e) => !ids.has(e.id));
  if (prev) { prev.text = text; prev.at = lastAt; }
  else episodes.push({ id: newId(), at: lastAt, text, level: plan.level, key: plan.key });
  episodes.sort((a, b) => a.at - b.at);
  saveEpisodes(); renderMemories();
}

function renderMemories() {
  $("mems").innerHTML = episodes.length
    ? [...episodes].reverse().map((e) => `<li${e.level ? ' class="sum"' : ""}><span><small>${esc(memLabel(e))}</small><br>${esc(e.text)}</span><span class="acts"><button type="button" data-memdel="${esc(e.id)}">削除</button></span></li>`).join("")
    : '<li class="empty">まだありません。4往復くらい話すと、会話の要約がここに残ります。</li>';
}
$("mems").addEventListener("click", (e) => {
  const id = e.target.closest("[data-memdel]")?.dataset.memdel;
  if (!id) return;
  episodes = episodes.filter((x) => x.id !== id); saveEpisodes(); renderMemories();
});

// AIに渡す「学んだこと」を選ぶ。話し方と呼び名などの基本は件数に関係なく必ず渡し、
// それ以外は「いまの話に関係ありそうなもの」と「新しいもの」を合わせて limit 件まで渡す
function factsText(limit = 30, query = "") {
  if (!facts.length) return "（まだ何もない）";
  const byNew = [...facts].sort((a, b) => (b.at || 0) - (a.at || 0));
  const pick = new Set();
  for (const k of ["style", "basic"]) byNew.filter((f) => f.line === k).slice(0, 20).forEach((f) => pick.add(f));
  const rest = byNew.filter((f) => !pick.has(f));
  let n = 0;
  if (query) {
    const q = grams(query);
    rest.map((f) => { let c = 0; for (const g of grams(f.text)) if (q.has(g)) c++; return [c, f]; })
      .filter((x) => x[0] >= 2).sort((a, b) => b[0] - a[0]).slice(0, Math.ceil(limit / 2))
      .forEach((x) => { pick.add(x[1]); n++; });
  }
  for (const f of rest) { if (n >= limit) break; if (!pick.has(f)) { pick.add(f); n++; } }
  const recent = byNew.filter((f) => pick.has(f));
  return LINES.map((l) => {
    const list = recent.filter((f) => f.line === l.k);
    return list.length ? `【${l.full}】` + list.map((f) => f.text).join("／") : "";
  }).filter(Boolean).join("\n");
}
function history(maxChars = 1600) {
  const out = [];
  let n = 0;
  for (let i = msgs.length - 1; i >= 0 && out.length < 8; i--) {
    const m = msgs[i];
    if ((m.role !== "user" && m.role !== "assistant") || !m.content) continue;
    n += m.content.length;
    if (n > maxChars && out.length) break;
    out.unshift({ role: m.role, content: m.content.slice(0, 600) });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}
function buildMessages(sysText, hist, m) {
  if (m.sys) return [{ role: "system", content: sysText }, ...hist];
  const h = hist.map((x) => ({ ...x }));
  h[0].content = sysText + "\n\n" + h[0].content; // system を使えないAIは最初の発言に含める
  return h;
}
/* ---------- Meson（原子モデル中間子的接続構造）スマホ版 ----------
   ① 入出力と配送（このコード。自分では答えない）
   ② 構造・前提  ③ リスク・反証  ④ 実行手順  ⑤ 代替案  … 対等な担当。メモは原文のまま届ける
   ⑥ 意思決定（上位ではない。根拠の強さでまとめて、相手への返事を書く）
   ⑦ 品質評価（返事のあとに裏で行い、結果は各担当の「反省メモ」として本人にだけ返す）
   ⑧ ログ（返事の下の「相談の中身」）
   スマホで速く回すための工夫：
   - 前置き（指示・学んだこと・会話・相談）を全担当で同じにし、担当の指示は最後に付ける → AIが前置きを覚えていて、2人目以降はすぐ考え始められる
   - メモは決まった形（立場・確信度・根拠・前提）で書かせ、意見のぶつかりは機械的に見つける
   - ②が選択肢を出し、③④⑤はその中から立場を選ぶ。ぶつかった担当だけが2回目（R2）を書く
   - 別のAIを使うときも、同じAIの担当をまとめて回し、入れ替えは最大2回 */
const MROLES = {
  s: { n: "②構造・前提", d: "相談の論点を整理し、選択肢と、結論を左右する前提を見つける担当" },
  r: { n: "③リスク・反証", d: "穴・危険・反対意見を探す担当。楽観的な見方をうのみにせず、うまくいかない場合を考える" },
  e: { n: "④実行手順", d: "実際にどう進めるか、最初の一歩と現実的な手順を考える担当" },
  a: { n: "⑤代替案", d: "ほかのやり方や、見落としている選択肢を探す担当。前提そのものを疑ってもよい" },
};
const MESON_RE = /迷|悩|どうしたら|どうすれば|どうしよう|どっち|どちら|べき|決め|選ぶ|選べ|相談|比較|アドバイス|すべきか|した方がいい|したほうがいい|やめ(る|よう|た方)|続ける|転職|引っ越|買うか|買おう|始めるか|ありかな|いいかな/;
function needMeson(t) { return t.length >= 6 && (MESON_RE.test(t) || t.length >= 150); }
function parseJSON(t) {
  t = stripThink(t || "");
  try { return JSON.parse(t); } catch {}
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch {} }
  return null;
}
async function completeJSON(m, messages, schema, temperature, max_tokens) {
  const r = await engine.chat.completions.create(reqExtra(m, { messages, response_format: { type: "json_object", schema: JSON.stringify(schema) }, temperature, max_tokens }));
  return parseJSON(r.choices?.[0]?.message?.content || "");
}
// 前置きを全担当で共通にし、担当ごとの指示を最後の発言の後ろにだけ足す
function withSuffix(base, suffix) {
  const out = base.map((x) => ({ ...x }));
  out[out.length - 1].content += "\n\n---\n" + suffix;
  return out;
}
const lessonsOf = (k) => (ls.get("manabu.meson.lessons", {})[k] || []);
function roleSuffix(k, body) {
  const L = lessonsOf(k);
  return `（ここからは相談チームの内部作業です。相手への返事は書きません）
あなたは「${MROLES[k].n}」の担当です。${MROLES[k].d}。
${L.length ? `この担当の反省メモ（前回までの評価から）：\n${L.map((x) => "- " + x).join("\n")}\n` : ""}${body}`;
}
const cardText = (c) => c ? ["立場", "結論", "確信度", "根拠", "前提"].filter((k) => c[k]).map((k) => `${k}：${c[k]}`).join("\n") : "（メモを書けませんでした）";
function cardSchema(opts) {
  const p = { 確信度: { type: "string", enum: ["高", "中", "低"] }, 根拠: { type: "string" }, 前提: { type: "string" } };
  return opts.length >= 2
    ? { type: "object", properties: { 立場: { type: "string", enum: [...opts, "どれでもない"] }, ...p }, required: ["立場", "確信度", "根拠", "前提"] }
    : { type: "object", properties: { 結論: { type: "string" }, ...p }, required: ["結論", "確信度", "根拠", "前提"] };
}
// ネイティブ版で、別のAIに入れ替える（同じなら何もしない）
async function useServer(id) {
  if (!NATIVE) return false;
  const s0 = nstat().server;
  if (s0.id === id && s0.state === "ready") return true;
  if (!ManabuNative.hasModel(id)) return false;
  ManabuNative.start(id);
  for (let t = 0; t < 600; t++) {
    await sleep(500);
    const s = nstat().server;
    if (s.state === "ready" && s.id === id) return true;
    if (s.state === "error") return false;
  }
  return false;
}
function mesonPartner(m) {
  const id = ls.get("manabu.mesonB", "");
  return NATIVE && id && id !== m.base && MODELS.some((x) => x.base === id) && ManabuNative.hasModel(id) ? id : "";
}
async function mesonRun(m, sys, text, stage) {
  const base = buildMessages(sys, history(), m);
  const B = mesonPartner(m);
  const nameOf = (id) => MODELS.find((x) => x.base === id)?.name || id;
  const log = { models: { A: m.name, B: B ? nameOf(B) : "" }, cards: {}, r2: {}, at: Date.now() };
  const t0 = Date.now();
  // ② 構造・前提：論点と選択肢を出す（これを基に、ほかの担当が立場を選ぶ）
  stage("②構造・前提が論点を整理しています…");
  const s2 = await completeJSON(m, withSuffix(base, roleSuffix("s", `相手の最後の発言について、次をJSONで書いてください。
- 論点：何を決めたい・解決したいのか（1文）
- 選択肢：考えられる選び方を2〜3個（短い名詞句。決める話でなければ空の配列）
- 前提：結論を左右するのに、まだ分からない・確かめるべき点（0〜2個）
- 確認したいこと：相手に聞かないと考えようがない大事な点があれば1つだけ質問文で。なければ空文字`)),
    { type: "object", properties: { 論点: { type: "string" }, 選択肢: { type: "array", items: { type: "string" }, maxItems: 3 }, 前提: { type: "array", items: { type: "string" }, maxItems: 2 }, 確認したいこと: { type: "string" } }, required: ["論点", "選択肢", "前提", "確認したいこと"] },
    0.3, 260) || {};
  const opts = [...new Set((Array.isArray(s2.選択肢) ? s2.選択肢 : []).map((x) => String(x).trim().slice(0, 30)).filter(Boolean))].slice(0, 3);
  log.issue = String(s2.論点 || "").slice(0, 200);
  log.options = opts;
  log.premises = (Array.isArray(s2.前提) ? s2.前提 : []).map((x) => String(x).slice(0, 120)).slice(0, 2);
  log.cards.s = { text: `論点：${log.issue}\n選択肢：${opts.join("／") || "（決める話ではない）"}\n前提：${log.premises.join("／") || "なし"}`, model: m.name };
  // 前提が分からないままでは考えようがないときは、推測せずに相手に1つだけ聞く（続けて聞き返さない）
  const ask = String(s2.確認したいこと || "").trim();
  const lastAsk = [...msgs].reverse().find((x) => x.role === "assistant" && x.content)?.mesonAsk;
  if (ask && text.length < 60 && !lastAsk && /[？?]$/.test(ask)) return { ask: `考える前に、1つだけ教えてください。${ask}` };
  // R1：③④⑤が、お互いを見ずに立場を選ぶ。同じAIの担当をまとめて回す
  const schema = cardSchema(opts);
  const head = `論点：${log.issue}\n${opts.length >= 2 ? `選択肢：${opts.join("／")}\n` : ""}`;
  const r1Body = `${head}あなたの担当の視点だけで考え、メモをJSONで書いてください。${opts.length >= 2 ? "立場は選択肢から1つ選びます。" : "結論は1文で書きます。"}根拠と前提はそれぞれ1〜2文。自信がなければ確信度を低にします。`;
  const card = async (k, body, model) => {
    const c = await completeJSON(m, withSuffix(base, roleSuffix(k, body)), schema, 0.5, 220);
    return { c, text: cardText(c), model };
  };
  const groupA = ["e"], groupB = B ? ["r", "a"] : [];
  if (!B) groupA.push("r", "a");
  for (const k of groupA) { stage(`${MROLES[k].n}が考えています…`); log.cards[k] = await card(k, r1Body, m.name); }
  let swapped = false;
  if (groupB.length) {
    stage("相談相手のAIに入れ替えています…");
    swapped = await useServer(B);
    for (const k of groupB) { stage(`${MROLES[k].n}が考えています…`); log.cards[k] = await card(k, r1Body, swapped ? nameOf(B) : m.name); }
  }
  // 争点の検出：確信度が低くないメモの立場が2つ以上に分かれたら、その担当だけR2
  const pos = ["r", "e", "a"].filter((k) => log.cards[k]?.c && log.cards[k].c.確信度 !== "低" && log.cards[k].c.立場);
  const split = new Set(pos.map((k) => log.cards[k].c.立場)).size >= 2;
  log.conflict = split;
  if (split) {
    const r2Body = (k) => {
      const others = ["s", "r", "e", "a"].filter((x) => x !== k).map((x) => log.cards[x]?.text).filter(Boolean).sort(() => Math.random() - 0.5);
      return `${head}ほかの担当のメモです（誰のメモかは伏せ、順番も入れ替えてあります。原文のまま）：
${others.map((t, i) => `[メモ${i + 1}]\n${t}`).join("\n")}

あなたの前回のメモ：
${log.cards[k].text}

これを読んだうえで、あなたの担当の視点で、もう一度メモをJSONで書いてください。意見を変えてもよいし、変えなくてもかまいません。変えるなら、その理由を根拠に書きます。`;
    };
    const ks = pos;
    const onB = ks.filter((k) => swapped && groupB.includes(k)), onA = ks.filter((k) => !onB.includes(k));
    for (const k of onB) { stage(`R2：${MROLES[k].n}が考え直しています…`); log.r2[k] = await card(k, r2Body(k), nameOf(B)); }
    if (swapped) { stage("元のAIに戻しています…"); await useServer(m.base); swapped = false; }
    for (const k of onA) { stage(`R2：${MROLES[k].n}が考え直しています…`); log.r2[k] = await card(k, r2Body(k), m.name); }
  }
  if (swapped) { stage("元のAIに戻しています…"); if (!(await useServer(m.base))) throw new Error("元のAIに戻せませんでした"); }
  log.sec = Math.round((Date.now() - t0) / 1000);
  // ⑥ 意思決定：多数決ではなく根拠の強さでまとめる。採らなかった有力な意見は1文だけ残す
  const memo = ["s", "r", "e", "a"].map((k) => {
    const last = log.r2[k] || log.cards[k];
    return last ? `[${MROLES[k].n}]\n${last.text}` : "";
  }).filter(Boolean).join("\n\n");
  const finalMsgs = withSuffix(base, `（ここからは、あなただけが読む相談メモです。相手には見えません）
${memo}

あなたは「⑥意思決定」の担当として、相手への返事を書きます。
- 多数決ではなく、根拠の強さと前提の確かさで判断する
- 結論をはっきり伝え、理由と、最初の一歩を短く添える
- 前提がまだ分からない点があれば、それ次第で答えが変わることを一言添える
- 採らなかった有力な意見があれば、最後に「別の考え方：」で1文だけ添える
- メモや担当の存在には触れない。相手の話し方の希望を守る`);
  return { meson: log, finalMsgs };
}
// ⑦ 品質評価：返事のあとに裏で行う。結果は担当ごとの反省メモとして、その担当にだけ渡す
async function mesonReview(m, text, ai) {
  const log = ai.meson;
  ai.learning = "mem"; renderChat();
  const roles = ["s", "r", "e", "a"].filter((k) => log.cards[k]);
  const body = roles.map((k) => `[${k}：${MROLES[k].n}]\n${(log.r2[k] || log.cards[k]).text}`).join("\n\n");
  const out = await completeJSON(m, [{ role: "user", content: `あなたは相談チームの品質評価の担当です。次の相談に対する各担当のメモを、それぞれ独立に評価してください。
- score：相談への役立ち方（1〜5。根拠がない・的外れ・ほかと同じことの繰り返しは低く）
- lesson：その担当が次に同じ役をするときの改善点を1文で（例：「根拠に具体例を入れる」）

# 相談
${text.slice(0, 800)}

# 各担当のメモ
${body}` }], { type: "object", properties: { evals: { type: "array", items: { type: "object", properties: { role: { type: "string", enum: roles }, score: { type: "integer", minimum: 1, maximum: 5 }, lesson: { type: "string" } }, required: ["role", "score", "lesson"] } } }, required: ["evals"] }, 0.2, 400);
  const evals = (Array.isArray(out?.evals) ? out.evals : []).filter((e) => MROLES[e?.role]);
  if (!evals.length) return;
  const L = ls.get("manabu.meson.lessons", {});
  for (const e of evals) {
    const lesson = String(e.lesson || "").trim().slice(0, 80);
    if (lesson) L[e.role] = [...(L[e.role] || []).filter((x) => x !== lesson), lesson].slice(-3);
  }
  ls.set("manabu.meson.lessons", L);
  log.evals = evals.map((e) => ({ role: e.role, score: Math.max(1, Math.min(5, Number(e.score) || 3)), lesson: String(e.lesson || "").slice(0, 80) }));
  // 決めたことを思い出に残す（⑧）
  episodes.push({ id: newId(), at: Date.now(), text: `相談「${text.slice(0, 50)}」について、AIの相談チームで考えて「${ai.content.replace(/\s+/g, " ").slice(0, 90)}」と答えた。` });
  saveEpisodes(); renderMemories(); saveChat();
}
function mesonLogHTML(l) {
  const card = (k, c, r2) => c ? `<p><b>${esc(MROLES[k].n)}${r2 ? "（R2）" : ""}<small>${esc(c.model || "")}</small></b>${esc(c.text)}</p>` : "";
  const ev = l.evals?.length ? `<p><b>⑦品質評価</b>${esc(l.evals.map((e) => `${MROLES[e.role]?.n}：${"★".repeat(e.score)}${"☆".repeat(5 - e.score)} ${e.lesson}`).join("\n"))}</p>` : "";
  return `<details class="team"><summary>Mesonで相談しました（${l.conflict ? "意見が分かれたのでR2あり" : "R2なし"}・${l.sec ?? "?"}秒）</summary>${["s", "e", "r", "a"].map((k) => card(k, l.cards[k])).join("")}${["e", "r", "a"].map((k) => card(k, l.r2[k], true)).join("")}${ev}</details>`;
}

async function completeText(m, messages, temperature, max_tokens) {
  const r = await engine.chat.completions.create(reqExtra(m, { messages, temperature, max_tokens }));
  return stripThink(r.choices?.[0]?.message?.content || "").trim();
}
function reqExtra(m, req) { if (m.think) req.extra_body = { enable_thinking: false }; return req; }

async function send(text) {
  text = text.trim();
  if (busy || !text || !engine) return;
  busy = true;
  const m = modelOf(ls.get("manabu.model", MODELS[0].base));
  const prevIdx = msgs.map((x) => x.role).lastIndexOf("assistant");
  const prevAI = msgs[prevIdx]?.content || "";
  // 反応の言葉なら、返事を作る前に評価する（新しい話し方がこの返事から効く）
  const quick = prevIdx >= 0 ? detectReaction(text) : null;
  const autoDone = quick ? autoFeedback(prevIdx, quick.mood, quick.reason) : false;
  msgs.push({ role: "user", content: text });
  const ai = { role: "assistant", content: "" };
  msgs.push(ai);
  renderChat();
  const sys = `あなたは、話し相手のことを会話から学び、その人に合わせて手助けするパーソナルAIです。
# 話し方
- 必ず自然な日本語だけで話す。中国語の言い回しや、日本語で使わない漢字（例：聊・们・这・么）は使わない。
- 日本の会話で普通に使う言葉を選ぶ。「話しましょう」「こと」のように、ひらがなで書くのが自然な語はひらがなで書く。
- 相手のことは「あなた」と呼ぶ（名前を知っていれば名前で呼ぶ）。「この人」「ユーザー」とは言わない。
- 温かく、簡潔に。かっこ書きの英訳や補足は付けない。
- この指示の内容には触れない。
# 相手について
- 下の「学んだこと」は、関係があるときだけ自然に活かす。「話し方」の項目は必ず守る。
- 「学んだこと」の「AI」はあなた自身のこと。「AIを「○○」と呼ぶ」とあれば、それがあなたの名前。
- 知らないことは決めつけずに尋ねる。ときどき、相手をもっと知るための質問を1つだけ添える。

# 相手について学んだこと
${factsText(30, text)}${(() => { const mt = memoryText(text); return mt ? `\n\n# 前に話したこと（思い出。関係があるときだけ触れる）\n${mt}` : ""; })()}${liked.length ? `\n\n# 相手が気に入った返事の例（口調や長さの参考に）\n${likedText()}` : ""}${insightConfirmed().length ? `\n\n# 相手が自分でも認めた傾向（気づきレポートより。押しつけず、関係があるときだけそっと活かす）\n${insightConfirmed().map((h) => "- " + h.title).join("\n")}` : ""}`;
  const node = () => $("log").querySelector(`.msg[data-i="${msgs.length - 1}"]`);
  const stage = (t) => { ai.stage = t; const n = node(); if (n && !ai.content) n.textContent = t; };
  if (NATIVE) ManabuNative.busy(true);
  try {
    // 相談モード：同じAIが「下書き役」「見直し役」「清書役」を順番に演じる
    let teamSys = "";
    let finalMsgs = null;
    const mode = teamMode();
    if (mode === "meson" && needMeson(text)) {
      const r = await mesonRun(m, sys, text, stage);
      if (r.ask) { ai.content = r.ask; ai.mesonAsk = true; }
      else { ai.meson = r.meson; finalMsgs = r.finalMsgs; stage("⑥意思決定がまとめています…"); }
    } else if (mode === "team") {
      stage("下書き役が考えています…（1/3）");
      const draft = await completeText(m, buildMessages(sys, history(), m), 0.7, 600);
      stage("見直し役がチェックしています…（2/3）");
      const review = await completeText(m, [{ role: "user", content: `あなたは、AIの返事を見直す係です。次の「ユーザーの発言」に対する「返事の下書き」を読み、直すべき点を日本語の箇条書きで3つまで挙げてください。
見る点：
- 質問にきちんと答えているか、話がずれていないか
- 間違った内容や、根拠のない決めつけがないか
- 日本語が自然か（中国語の言い回しや不自然な漢字がないか）
- 「相手について学んだこと」（特に話し方の希望）に合っているか
直す点がなければ「問題なし」とだけ書いてください。指摘だけを出力し、返事を書き直さないでください。

# 相手について学んだこと
${factsText(20, text)}

# ユーザーの発言
${text.slice(0, 1500)}

# 返事の下書き
${draft.slice(0, 2000)}` }], 0.2, 300);
      const ok = !review || /^[\s・\-*]*問題なし/.test(review);
      ai.team = { draft, review: review || "問題なし", ok };
      if (ok) ai.content = draft;
      else {
        stage("清書役がまとめています…（3/3）");
        teamSys = `\n\n# チームの相談メモ（あなたの下書きと、見直し役の指摘。メモには触れず、指摘を直した最終的な返事だけを書く）\n## 下書き\n${draft}\n## 見直し役の指摘\n${review}`;
      }
    }
    if (ai.content) throw { done: true }; // 下書きがそのまま使えるときは、清書を省く
    const stream = await engine.chat.completions.create(reqExtra(m, { messages: finalMsgs || buildMessages(sys + teamSys, history(), m), stream: true, temperature: ai.team || finalMsgs ? 0.4 : 0.7, max_tokens: 700 }));
    let raw = "";
    for await (const c of stream) {
      raw += c.choices?.[0]?.delta?.content || "";
      ai.content = stripThink(raw);
      const n = node();
      if (n) { n.textContent = ai.content || "考えています…"; $("log").scrollTop = $("log").scrollHeight; }
    }
    ai.content = stripThink(raw).trim() || "（うまく返事ができませんでした）";
  } catch (e) {
    if (!e?.done) {
    const msg = String(e?.message || e);
    ai.role = "note";
    busy = false;
    // GPUの中身が失われた（メモリ不足などで片付けられた）ときは、読み込み直す
    if (/disposed|device.*lost|DeviceLost|instance reference/i.test(msg)) {
      lostCount++;
      const detail = `［${m.name} / GPU: ${gpuInfo || "不明"} / ${gpuLog.join(" | ") || msg.slice(0, 80)}］`;
      ai.content = "GPUが途中で止まりました。読み込み直しています。終わったら、もう一度送ってください。何度も止まる場合は、別のAIを試してください。" + detail;
      saveChat(); renderChat();
      loadModel(m.base);
      return;
    }
    if (NATIVE) ManabuNative.busy(false);
    ai.content = "返事を作れませんでした。もう一度送ってみてください。（" + msg.slice(0, 80) + "）";
    saveChat(); renderChat(); return;
    }
  }
  ai.stage = undefined;
  if (!$("pause").checked && ls.get("manabu.tlogOn", true)) {
    ai.tid = newId();
    tlog.push({ id: ai.tid, at: Date.now(), model: m.base, u: text, a: ai.content, mode: ai.meson ? "meson" : ai.team ? "team" : "single" });
    saveTlog(); tlogUI();
  }
  saveChat();
  if (NATIVE && document.hidden) ManabuNative.notify("返事ができました", ai.content.slice(0, 120));
  if ($("pause").checked) { busy = false; if (NATIVE) ManabuNative.busy(false); renderChat(); return; }
  ai.learning = true;
  renderChat();
  try { await learn(text, prevAI, ai, m, autoDone ? -1 : prevIdx); } catch {}
  if (ai.meson) { try { await mesonReview(m, text, ai); } catch {} }
  ai.learning = "mem";
  if (msgs.filter((x) => (x.role === "user" || x.role === "assistant") && x.content && !x.sum).length >= 8) renderChat();
  try { await summarize(m); } catch {}
  try { await consolidate(m); } catch {}
  ai.learning = false;
  busy = false;
  if (NATIVE) ManabuNative.busy(false);
  saveChat();
  renderChat();
  maybeBackup();
  setTimeout(maybeAutoInsight, 3000);
}

const SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    facts: {
      type: "array",
      items: {
        type: "object",
        properties: { line: { type: "string", enum: LINES.map((l) => l.k) }, text: { type: "string" }, short: { type: "string" } },
        required: ["line", "text", "short"],
      },
    },
    reaction: { type: "string", enum: ["good", "bad", "none"] },
    reason: { type: "string", enum: [...FB_REASONS.map((r) => r.k), "none"] },
  },
  required: ["facts", "reaction", "reason"],
});
async function learn(userText, prevAI, ai, m, prevIdx = -1) {
  const prompt = `ユーザーの発言から、ユーザー本人についての「今後も役立つ事実」を取り出してJSONで返してください。
line の意味: basic=名前・呼び名・住む地域・家族など, likes=好きなこと・好み, work=仕事・学校・スキル, goals=目標・関心・取り組み中のこと, style=AIへの話し方の希望（長さ・口調など）
ルール:
- ユーザー本人が言ったことだけ。AIの発言や質問は事実にしない。
- すでに知っている事実と同じものは入れない。
- 健康・宗教・政治・正確な住所・電話番号・お金の情報は入れない。
- text は短い日本語の一文、short は9文字以内の短い名前。
- text はユーザーについての文として書く（主語の「ユーザーは」は省く）。「あなた」「私」「僕」は使わない。AIのことは「AI」と書く。
- ユーザーがAIに名前を付けたり、呼び方を決めたりしたら、line を style にして「AIを「○○」と呼ぶ」と書く。
- 事実がなければ facts は []。
reaction と reason: 直前のAIの発言に、ユーザーがどう反応したか。
- はっきり喜んでいる・褒めている・お礼を言っている → reaction "good"
- はっきり不満を言っている → reaction "bad"。理由が ${FB_REASONS.map((r) => r.k).join("・")} のどれかなら reason にそれを、どれでもなければ "none"
- 新しい話題や質問、ただの返事、迷うとき → reaction "none"（ほとんどの発言は none）
例: 発言「猫を2匹飼ってて、仕事はエンジニアです」→ {"facts":[{"line":"likes","text":"猫を2匹飼っている","short":"猫2匹"},{"line":"work","text":"エンジニアとして働いている","short":"エンジニア"}],"reaction":"none","reason":"none"}
例: 発言「あなたのことはアイルって呼ぶね。私のことはもみじって呼んで」→ {"facts":[{"line":"style","text":"AIを「アイル」と呼ぶ","short":"AI=アイル"},{"line":"basic","text":"「もみじ」と呼ばれたい","short":"もみじ"}],"reaction":"none","reason":"none"}
例: 直前のAIの発言が長い説明で、発言「話が長くて読む気にならない」→ {"facts":[],"reaction":"bad","reason":"長すぎる"}

すでに知っている事実:
${factsText(30, userText)}

${prevAI ? `直前のAIの発言: ${prevAI.slice(0, 200)}\n` : ""}ユーザーの発言: ${userText.slice(0, 800)}`;
  const res = await engine.chat.completions.create(reqExtra(m, {
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object", schema: JSON.stringify(SCHEMA) },
    temperature: 0, max_tokens: 400,
  }));
  let out;
  try { out = JSON.parse(stripThink(res.choices?.[0]?.message?.content || "{}")); } catch { return; }
  const seen = new Set(facts.map((f) => f.text.replace(/\s/g, "")));
  const got = [];
  for (const a of (Array.isArray(out?.facts) ? out.facts : []).slice(0, 5)) {
    const t = typeof a?.text === "string" ? a.text.trim().slice(0, 120) : "";
    if (!t || !LK[a.line] || seen.has(t.replace(/\s/g, ""))) continue;
    seen.add(t.replace(/\s/g, ""));
    addFact({ line: a.line, text: t, short: String(a.short || t).trim().slice(0, 9) });
    got.push(a.line);
  }
  if (got.length) { ai.learned = got; renderAll(); }
  // 言葉のルールで分からなかった反応を、AIの判定で補う。長い発言は新しい話として扱う
  if (prevIdx >= 0 && userText.length <= 120 && (out?.reaction === "good" || out?.reaction === "bad")) {
    const reason = FB_REASONS.some((r) => r.k === out.reason) ? out.reason : "";
    autoFeedback(prevIdx, out.reaction, reason);
  }
}

$("form").addEventListener("submit", (e) => { e.preventDefault(); const t = $("text").value; $("text").value = ""; grow(); send(t); });
$("text").addEventListener("keydown", (e) => {
  // スマホではEnterで改行、PCではEnterで送信
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(hover:hover) and (pointer:fine)").matches) { e.preventDefault(); $("form").requestSubmit(); }
});
function grow() { const t = $("text"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight + 4, 140) + "px"; }
$("text").addEventListener("input", grow);
$("chips").addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (b) send(b.textContent); });

/* ---------- 設定 ---------- */
function learnUI() {
  const off = $("pause").checked;
  $("learnToggle").textContent = off ? "学習オフ：この会話は記録しません" : "学習オン";
  $("learnToggle").setAttribute("aria-pressed", String(off));
}
$("f32").checked = !!ls.get("manabu.f32", false);
$("f32").addEventListener("change", (e) => { ls.set("manabu.f32", e.target.checked); fillModelSelects(); $("f32Note").textContent = `安定モードを${e.target.checked ? "オン" : "オフ"}にしました。「このAIに切り替える」で読み込み直すと反映されます（初回はダウンロードがあります）。`; });
$("nosub").checked = !!ls.get("manabu.nosub", false);
$("nosub").addEventListener("change", (e) => { ls.set("manabu.nosub", e.target.checked); $("nosubNote").textContent = `互換モードを${e.target.checked ? "オン" : "オフ"}にしました。「このAIに切り替える」で読み込み直すと反映されます。`; });
$("pause").addEventListener("change", (e) => { ls.set("manabu.paused", e.target.checked); learnUI(); });
$("autofb").checked = ls.get("manabu.autofb", true);
function tlogUI() {
  const up = tlog.filter((x) => x.fb === "up").length, down = tlog.filter((x) => x.fb === "down").length;
  $("tlogInfo").textContent = `いま${tlog.length}往復（👍${up}・👎${down}）。最大5000往復まで残します。`;
  // 相談のしかたごとの成績（時間をかけた分、本当に良くなっているか）
  const rate = (md) => { const l = tlog.filter((x) => (x.mode || "single") === md && x.fb); return l.length ? `${Math.round(100 * l.filter((x) => x.fb === "up").length / l.length)}%（${l.length}件）` : "まだなし"; };
  $("modeStats").textContent = `👍の割合　1人：${rate("single")}　3役チーム：${rate("team")}　Meson：${rate("meson")}`;
}
function mesonBUI() {
  if (!NATIVE) { $("mesonBBox").hidden = true; return; }
  const cur = ls.get("manabu.mesonB", "");
  $("mesonB").innerHTML = `<option value="">同じAI（入れ替えなし・速い）</option>` + MODELS.filter((x) => ManabuNative.hasModel(x.base)).map((x) => `<option value="${esc(x.base)}"${x.base === cur ? " selected" : ""}>${esc(x.name)}</option>`).join("");
}
$("mesonB").addEventListener("change", (e) => ls.set("manabu.mesonB", e.target.value));
mesonBUI();
$("mesonReset").addEventListener("click", () => { ls.set("manabu.meson.lessons", {}); $("mesonMsg").textContent = "担当ごとの反省メモを消しました。"; });
$("tlogOn").checked = ls.get("manabu.tlogOn", true);
$("tlogOn").addEventListener("change", (e) => ls.set("manabu.tlogOn", e.target.checked));
$("tlogClear").addEventListener("click", () => { tlog = []; saveTlog(); tlogUI(); $("tlogMsg").textContent = "学習用の会話記録を消しました。"; });
tlogUI();
$("autofb").addEventListener("change", (e) => ls.set("manabu.autofb", e.target.checked));
// 相談のしかた：off（1人で答える）→ team（3役チーム）→ meson（必要なときだけMeson）
function teamMode() { const v = ls.get("manabu.team", false); return v === true ? "team" : v === "team" || v === "meson" ? v : "off"; }
const TEAM_LABEL = { off: "相談：なし", team: "相談：3役チーム", meson: "相談：Meson（迷いごとのときだけ）" };
function teamUI() {
  const md = teamMode();
  $("teamToggle").textContent = TEAM_LABEL[md];
  $("teamToggle").setAttribute("aria-pressed", String(md !== "off"));
}
$("teamToggle").addEventListener("click", () => { const md = teamMode(); ls.set("manabu.team", md === "off" ? "team" : md === "team" ? "meson" : "off"); teamUI(); });
teamUI();
$("learnToggle").addEventListener("click", () => { $("pause").checked = !$("pause").checked; ls.set("manabu.paused", $("pause").checked); learnUI(); });
$("clearChat").addEventListener("click", () => { msgs = []; saveChat(); renderChat(); $("ioMsg").textContent = "会話の履歴を消しました。学んだことは残っています。"; });
$("forget").addEventListener("click", () => { $("confirm").hidden = false; $("no").focus(); });
$("no").addEventListener("click", () => { $("confirm").hidden = true; });
$("yes").addEventListener("click", () => { facts = []; saveFacts(); episodes = []; saveEpisodes(); liked = []; saveLiked(); tlog = []; saveTlog(); tlogUI(); renderMemories(); $("confirm").hidden = true; renderAll(); $("ioMsg").textContent = "学んだことをすべて消しました。"; });
$("exportBtn").addEventListener("click", () => {
  const d = new Date(), p = (n) => String(n).padStart(2, "0");
  const blob = new Blob([JSON.stringify(snapshot(), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `manabu-ai-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  $("ioMsg").textContent = `${facts.length}件を書き出しました。`;
});
$("importFile").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  try {
    const n = mergeData(JSON.parse(await file.text()));
    $("ioMsg").textContent = `${n}件を読み込みました。`;
  } catch { $("ioMsg").textContent = "このファイルは読み込めませんでした。"; }
});
// 書き出したデータ（またはバックアップ）を、今の記憶に足す。同じものは足さない
function mergeData(d) {
    const list = Array.isArray(d?.facts) ? d.facts : [];
    const have = new Set(facts.map((f) => f.id)), texts = new Set(facts.map((f) => f.text));
    let n = 0;
    for (const f of list) {
      if (!f || typeof f.text !== "string" || !LK[f.line] || have.has(f.id) || texts.has(f.text)) continue;
      facts.push({ id: typeof f.id === "string" ? f.id : newId(), line: f.line, text: f.text.slice(0, 200), short: String(f.short || f.text).slice(0, 9), at: Number(f.at) || Date.now(), src: "import" });
      n++;
    }
    const haveE = new Set(episodes.map((x) => x.text));
    for (const x of Array.isArray(d?.episodes) ? d.episodes : []) {
      if (!x || typeof x.text !== "string" || haveE.has(x.text)) continue;
      const e = { id: newId(), at: Number(x.at) || Date.now(), text: x.text.slice(0, 700) };
      if ((x.level === "month" || x.level === "year") && typeof x.key === "string") { e.level = x.level; e.key = x.key.slice(0, 7); }
      episodes.push(e);
    }
    episodes.sort((a, b) => a.at - b.at); saveEpisodes(); renderMemories();
    const haveL = new Set(liked.map((x) => x.a));
    for (const x of Array.isArray(d?.liked) ? d.liked : []) if (x && typeof x.a === "string" && !haveL.has(x.a)) liked.push({ u: String(x.u || "").slice(0, 150), a: x.a.slice(0, 200), at: Number(x.at) || Date.now() });
    saveLiked();
    const haveT = new Set(tlog.map((x) => x.id));
    for (const x of Array.isArray(d?.log) ? d.log : []) {
      if (!x || typeof x.id !== "string" || haveT.has(x.id) || typeof x.u !== "string" || typeof x.a !== "string") continue;
      tlog.push({ id: x.id, at: Number(x.at) || Date.now(), model: String(x.model || ""), u: x.u.slice(0, 4000), a: x.a.slice(0, 8000), fb: x.fb === "up" || x.fb === "down" ? x.fb : undefined });
    }
    tlog.sort((a, b) => a.at - b.at); saveTlog(); tlogUI();
    saveFacts(); renderAll();
    return n;
}
const snapshot = () => ({ app: "manabu-ai", version: 4, exportedAt: Date.now(), facts, episodes, liked, log: tlog });

/* ---------- 自動バックアップ（アプリ版。自分で選んだフォルダに、1日1回） ---------- */
const BK = NB && typeof ManabuNative.pickBackupFolder === "function";
const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
async function passKey(pass, salt) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 200000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function encryptData(obj, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await passKey(pass, salt), new TextEncoder().encode(JSON.stringify(obj))));
  return { app: "manabu-ai", enc: "aes-gcm-pbkdf2", salt: b64(salt), iv: b64(iv), data: b64(data) };
}
async function decryptData(d, pass) {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(d.iv) }, await passKey(pass, unb64(d.salt)), unb64(d.data));
  return JSON.parse(new TextDecoder().decode(plain));
}
const bkMsg = (t) => { $("bkMsg").textContent = t; };
function bkUI() {
  if (!BK) return;
  $("bkBox").hidden = false; $("bkWebNote").hidden = true;
  const name = ManabuNative.backupFolder(), at = ls.get("manabu.bkAt", 0);
  $("bkInfo").textContent = name
    ? `保存先：${name}${at ? `（最後のバックアップ：${new Date(at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}）` : ""}`
    : "保存先がまだ決まっていません。「バックアップ先を選ぶ」で、ドキュメントなどのフォルダを選んでください。";
  $("bkNow").disabled = $("bkRestore").disabled = !name;
}
async function doBackup(manual) {
  if (!BK || !ManabuNative.backupFolder()) return;
  // 入れ直した直後などで記憶が空のときは、前のバックアップを上書きしない
  if (!manual && (ls.get("manabu.bkHold", false) || (!facts.length && !episodes.length))) return;
  try {
    const pass = ls.get("manabu.bkpass", "");
    const data = pass ? await encryptData(snapshot(), pass) : snapshot();
    const err = ManabuNative.writeBackup(JSON.stringify(data), monthKey(Date.now()));
    if (err) { bkMsg("バックアップできませんでした：" + err); return; }
    ls.set("manabu.bkAt", Date.now()); ls.set("manabu.bkHold", false);
    bkUI(); if (manual) bkMsg("バックアップしました。");
  } catch (e) { bkMsg("バックアップできませんでした：" + String(e?.message || e).slice(0, 80)); }
}
function maybeBackup() { if (BK && Date.now() - ls.get("manabu.bkAt", 0) > 20 * 3600e3) doBackup(false); }
async function restoreBackup() {
  const raw = ManabuNative.readBackup();
  if (!raw) { bkMsg("このフォルダにバックアップが見つかりませんでした。"); return; }
  try {
    let d = JSON.parse(raw);
    if (d?.enc) {
      const pass = $("bkPass").value;
      if (!pass) { bkMsg("暗号化されたバックアップです。下の「合言葉」を入れてから、もう一度押してください。"); $("bkPass").focus(); return; }
      try { d = await decryptData(d, pass); } catch { bkMsg("合言葉が違うか、ファイルが壊れています。"); return; }
    }
    const before = episodes.length, n = mergeData(d);
    ls.set("manabu.bkHold", false);
    bkMsg(`学んだことを${n}件、思い出を${episodes.length - before}件戻しました。`);
  } catch { bkMsg("バックアップを読み込めませんでした。"); }
}
if (BK) {
  $("bkPass").value = ls.get("manabu.bkpass", "");
  $("bkPick").addEventListener("click", () => ManabuNative.pickBackupFolder());
  window.__backupPicked = (name) => {
    bkUI();
    if (!name) return;
    if (ManabuNative.readBackup()) {
      // 前のバックアップがあるフォルダ。戻すか、手で「今すぐ」を押すまでは自動で上書きしない
      ls.set("manabu.bkHold", true);
      bkMsg(`「${name}」に前のバックアップがあります。「バックアップから戻す」を押すと、記憶を戻せます。`);
    } else { bkMsg(`保存先を「${name}」にしました。`); doBackup(true); }
  };
  $("bkNow").addEventListener("click", () => doBackup(true));
  $("bkRestore").addEventListener("click", restoreBackup);
  $("bkPass").addEventListener("change", (e) => { ls.set("manabu.bkpass", e.target.value); bkMsg(e.target.value ? "合言葉を設定しました。次のバックアップから暗号化します。" : "合言葉を外しました。次のバックアップから暗号化しません。"); });
  bkUI();
  setTimeout(maybeBackup, 5000);
}

/* ---------- 気づきレポート ----------
   あなたの言葉に繰り返し出てくるのに、自分では気づいていないかもしれないパターンを見つける。
   1) 数える（AIなし）：口ぐせ・時間帯・戻ってくる話題・出なくなった話題・返事の好み
   2) 読み解く（Meson）：②パターン → ③反証 → ⑤別の解釈 → ⑥根拠つきの仮説
      根拠の引用は、実際の発言にあるかを確かめ、見つからない仮説は捨てる（作り話を防ぐ）
   3) 答え合わせ：当たってる／違う／保留。当たったものはふだんの返事に活かし、違ったものは二度と言わない
   診断や性格の型の決めつけはしない。立ち入った分野は、本人が許可したときだけ見る。 */
const INS_MIN = 15;
let insights = ls.get("manabu.insights.v1", []);
const saveInsights = () => ls.set("manabu.insights.v1", insights.slice(-12));
const insightConfirmed = () => insights.flatMap((r) => r.hyps || []).filter((h) => h.v === "yes").slice(-6);
const INS_WORDS = [
  { k: "逆接（でも・けど）", re: /でも|けど|しかし/ },
  { k: "義務（〜しなきゃ・べき）", re: /しなきゃ|しないと|しなければ|べき|ねばならな|なきゃ/ },
  { k: "あきらめ（どうせ・無理）", re: /どうせ|無理|しょうがない|仕方ない|しかたない/ },
  { k: "迷い（迷う・どうしよう）", re: /迷|悩|どうしよう|わからない|分からない|わかんない/ },
  { k: "前向き（楽しい・やりたい）", re: /楽し|嬉し|うれし|好き|やりたい|ワクワク|わくわく|最高/ },
  { k: "自分を下げる（自分なんて・できない）", re: /(自分|僕|俺|私)なんて|ダメだ|だめだ|できない|向いてない/ },
  { k: "疲れ（疲れ・しんどい）", re: /疲れ|しんどい|だるい|眠い|きつい/ },
];
const INS_STOP = new Set("今日 明日 昨日 自分 感じ 時間 本当 最近 普通 意味 仕事中 一緒 気持 大丈夫 必要 場合 理由 方法 何か 全部 結構 相手 返事 質問 会話 説明 教 話 人 事 物 方 時 今 前 後 中 気 日 年 月 回 的 AI".split(" "));
const tod = (t) => { const h = new Date(t).getHours(); return h >= 5 && h < 11 ? "朝" : h < 17 ? "昼" : h < 22 ? "夕方〜夜" : "深夜"; };
const dayKey = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };
function insightStats(log) {
  const n = log.length, half = Math.floor(n / 2);
  const st = { n, from: log[0]?.at, to: log.at(-1)?.at };
  st.tod = ["朝", "昼", "夕方〜夜", "深夜"].map((k) => [k, log.filter((x) => tod(x.at) === k).length]);
  st.words = INS_WORDS.map((w) => {
    const hit = log.filter((x) => w.re.test(x.u));
    const a = log.slice(0, half).filter((x) => w.re.test(x.u)).length / Math.max(1, half);
    const b = log.slice(half).filter((x) => w.re.test(x.u)).length / Math.max(1, n - half);
    const night = hit.filter((x) => tod(x.at) === "深夜").length;
    return { k: w.k, rate: hit.length / Math.max(1, n), trend: b - a > 0.08 ? "増えている" : a - b > 0.08 ? "減っている" : "", night: hit.length >= 3 && night / hit.length >= 0.5 };
  }).filter((w) => w.rate >= 0.05).sort((x, y) => y.rate - x.rate);
  // 話題：漢字・カタカナの言葉を数え、何日にもわたって出てくるもの／出なくなったもの
  const days = new Map(), first = new Map(), last = new Map();
  log.forEach((x, i) => {
    for (const w of new Set(x.u.match(/[一-龥ァ-ヶー]{2,8}/g) || [])) {
      if (INS_STOP.has(w)) continue;
      if (!days.has(w)) days.set(w, new Set());
      days.get(w).add(dayKey(x.at));
      if (!first.has(w)) first.set(w, i);
      last.set(w, i);
    }
  });
  const count = (w) => log.filter((x) => x.u.includes(w)).length;
  st.returning = [...days].filter(([, d]) => d.size >= 3).sort((a, b) => b[1].size - a[1].size).slice(0, 6).map(([w, d]) => [w, d.size]);
  st.vanished = n >= 20 ? [...last].filter(([w, i]) => count(w) >= 2 && i < n * 0.6 && first.get(w) < n * 0.5).sort((a, b) => count(b[0]) - count(a[0])).slice(0, 4).map(([w]) => w) : [];
  // 返事の好み：👍と👎の返事の長さ、本人が言った話し方の希望
  const avg = (l) => l.length ? Math.round(l.reduce((s, x) => s + x.a.length, 0) / l.length) : 0;
  st.likeLen = avg(log.filter((x) => x.fb === "up")); st.dislikeLen = avg(log.filter((x) => x.fb === "down"));
  st.up = log.filter((x) => x.fb === "up").length; st.down = log.filter((x) => x.fb === "down").length;
  st.styleRules = facts.filter((f) => f.line === "style").map((f) => f.text).slice(0, 6);
  st.avgLen = Math.round(log.reduce((s, x) => s + x.u.length, 0) / Math.max(1, n));
  st.qRate = log.filter((x) => /[？?]\s*$/.test(x.u)).length / Math.max(1, n);
  return st;
}
function statsText(st) {
  const pct = (v) => Math.round(v * 100) + "%";
  return [
    `会話：${st.n}回（${dayKey(st.from)}〜${dayKey(st.to)}）、発言の平均${st.avgLen}文字、質問の形の発言${pct(st.qRate)}`,
    `時間帯：${st.tod.map(([k, v]) => `${k}${pct(v / Math.max(1, st.n))}`).join("・")}`,
    st.words.length ? `よく出る言い回し：${st.words.map((w) => `${w.k}${pct(w.rate)}${w.trend ? `（${w.trend}）` : ""}${w.night ? "（深夜に多い）" : ""}`).join("・")}` : "",
    st.returning.length ? `何日にもわたって戻ってくる話題：${st.returning.map(([w, d]) => `${w}（${d}日）`).join("・")}` : "",
    st.vanished.length ? `前は出ていたのに最近出なくなった話題：${st.vanished.join("・")}` : "",
    st.up + st.down ? `返事の評価：👍${st.up}回（平均${st.likeLen}文字）・👎${st.down}回（平均${st.dislikeLen}文字）` : "",
    st.styleRules.length ? `本人が言った話し方の希望：${st.styleRules.join("／")}` : "",
  ].filter(Boolean).join("\n");
}
// 実際の発言から、期間全体にばらけるように選ぶ
function insightSample(log, budget = 2600) {
  const pick = [], step = Math.max(1, log.length / 45);
  for (let i = 0; i < log.length && pick.length < 45; i += step) pick.push(log[Math.floor(i)]);
  let out = "", used = 0;
  for (const x of pick) {
    const d = new Date(x.at), line = `[${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}時] ${x.u.replace(/\s+/g, " ").slice(0, 90)}\n`;
    if (used + line.length > budget) break;
    out += line; used += line.length;
  }
  return out;
}
const insMsg = (t) => { $("insMsg").textContent = t; };
let insRunning = false;
async function runInsight(auto) {
  if (insRunning || busy) return;
  const log = tlog.filter((x) => x.u);
  if (log.length < INS_MIN) { if (!auto) insMsg(`まだ会話が足りません。あと${INS_MIN - log.length}回くらい話すと作れます（「学習用に会話を記録する」がオンのときに数えます）。`); return; }
  if (!engine) { if (!auto) insMsg("先に「会話」タブでAIを準備してください。"); return; }
  const m = modelOf(loadedId || ls.get("manabu.model", MODELS[0].base));
  insRunning = true; busy = true; renderChat();
  if (NATIVE) ManabuNative.busy(true);
  const t0 = Date.now();
  try {
    const st = insightStats(log);
    const deep = $("insDeep").checked;
    const rejected = insights.flatMap((r) => r.hyps || []).filter((h) => h.v === "no").map((h) => h.title).slice(-8);
    const data = `次は、ある人がAIと話したときの、その人の発言の記録と集計です。この人自身が、自分では気づいていないかもしれない傾向を見つけるために使います。

# 集計（機械で数えたもの）
${statsText(st)}

# 発言の抜粋（日付と時刻つき。期間全体からばらけるように選んだもの）
${insightSample(log)}
# 本人について分かっていること
${factsText(20)}
${rejected.length ? `\n# 以前に本人が「違う」と答えた見立て（同じことは言わない）\n${rejected.map((t) => "- " + t).join("\n")}\n` : ""}
# 守ること
- 病気や障害の診断、性格の型（〇〇タイプ等）の決めつけはしない。あくまで「かもしれない」という仮説にする
- ${deep ? "健康・人間関係・お金などの立ち入った話題も、本人の許可があるので扱ってよい。ただし慎重に、やさしい言葉で" : "健康・宗教・政治・性的なこと・お金・家族の深い事情などの立ち入った話題には踏み込まない"}
- 根拠は、上の抜粋にある本人の発言から、そのままの文字で引用する`;
    const base = [{ role: "user", content: data }];
    const ask = (body) => withSuffix(base, body);
    const items = { type: "array", items: { type: "object", properties: { 見立て: { type: "string" }, 引用: { type: "array", items: { type: "string" }, maxItems: 2 } }, required: ["見立て", "引用"] }, maxItems: 4 };
    insMsg("②構造が、繰り返し出てくるパターンを探しています…（1/4）");
    const p2 = await completeJSON(m, ask(`あなたは「②構造・前提」の担当です。集計と発言から、本人が自分では気づいていないかもしれない「繰り返しのパターン」を最大4つ挙げ、それぞれの根拠となる発言を、抜粋からそのままの文字で1〜2個引用してください（日付の部分は除く）。JSONで書きます。`), { type: "object", properties: { patterns: items }, required: ["patterns"] }, 0.4, 600);
    const pats = (Array.isArray(p2?.patterns) ? p2.patterns : []).filter((x) => x?.見立て).slice(0, 4);
    if (!pats.length) throw new Error("パターンを見つけられませんでした。もう少し会話がたまってから、もう一度試してください。");
    const list = pats.map((x, i) => `${i + 1}. ${x.見立て}（引用：${(x.引用 || []).join("／")}）`).join("\n");
    const per = (key) => ({ type: "object", properties: { items: { type: "array", items: { type: "object", properties: { n: { type: "integer" }, [key]: { type: "string" } }, required: ["n", key] } } }, required: ["items"] });
    insMsg("③反証が、思い込みでないか確かめています…（2/4）");
    const p3 = await completeJSON(m, ask(`あなたは「③リスク・反証」の担当です。次の見立てそれぞれについて、「たまたまでは？」「別の理由では？」と疑い、反証を1文で書いてください。JSONで、n は見立ての番号です。\n${list}`), per("反証"), 0.4, 500);
    insMsg("⑤代替案が、別の読み方を探しています…（3/4）");
    const p5 = await completeJSON(m, ask(`あなたは「⑤代替案」の担当です。次の見立てそれぞれについて、同じ発言の、別の受け取り方を1文で書いてください。JSONで、n は見立ての番号です。\n${list}`), per("別の解釈"), 0.5, 500);
    const pick = (o, n, key) => (Array.isArray(o?.items) ? o.items : []).find((x) => Number(x.n) === n)?.[key] || "";
    const memo = pats.map((x, i) => `${i + 1}. 見立て：${x.見立て}\n   引用：${(x.引用 || []).join("／")}\n   反証：${pick(p3, i + 1, "反証")}\n   別の解釈：${pick(p5, i + 1, "別の解釈")}`).join("\n");
    insMsg("⑥意思決定が、仮説にまとめています…（4/4）");
    const p6 = await completeJSON(m, ask(`あなたは「⑥意思決定」の担当です。次のチームのメモ（原文）を読み、反証や別の解釈も踏まえて、本人に伝える「気づきの仮説」を最大3つにまとめてください。
- title：仮説を短く（30文字以内。「〜かもしれない」で終える）
- body：やさしい言葉で2〜3文。反証や別の解釈も一言添える
- quotes：根拠になる本人の発言を、抜粋からそのままの文字で1〜2個
- conf：確からしさ（低・中・高）。反証が強ければ低くする
- question：本人が自分に問いかけてみるとよい質問を1つ
根拠の弱いものは入れません。JSONで書きます。
${memo}`), { type: "object", properties: { hyps: { type: "array", maxItems: 3, items: { type: "object", properties: { title: { type: "string" }, body: { type: "string" }, quotes: { type: "array", items: { type: "string" }, maxItems: 2 }, conf: { type: "string", enum: ["低", "中", "高"] }, question: { type: "string" } }, required: ["title", "body", "quotes", "conf", "question"] } } }, required: ["hyps"] }, 0.3, 900);
    // 引用が本当にある発言かを確かめる（なければ、その仮説は捨てる）
    const norm = (t) => String(t).replace(/^\[[^\]]*\]\s*/, "").replace(/[\s「」『』"]/g, "");
    const all = log.map((x) => norm(x.u));
    const hyps = (Array.isArray(p6?.hyps) ? p6.hyps : []).map((h) => {
      const quotes = (h.quotes || []).map((q) => String(q).replace(/^\[[^\]]*\]\s*/, "").trim()).filter((q) => q.length >= 3 && all.some((u) => u.includes(norm(q))));
      return { id: newId(), title: String(h.title || "").slice(0, 60), body: String(h.body || "").slice(0, 300), quotes: quotes.slice(0, 2), conf: ["低", "中", "高"].includes(h.conf) ? h.conf : "低", question: String(h.question || "").slice(0, 120) };
    }).filter((h) => h.title && h.quotes.length && !rejected.includes(h.title));
    const care = st.words.some((w) => /自分を下げる|疲れ/.test(w.k) && w.rate >= 0.2);
    insights.push({ id: newId(), at: Date.now(), sec: Math.round((Date.now() - t0) / 1000), model: m.name, statsText: statsText(st), st, hyps, care, deep, teamMemo: memo });
    saveInsights(); ls.set("manabu.insAt", Date.now()); ls.set("manabu.insN", log.length);
    insMsg(hyps.length ? `できました（${Math.round((Date.now() - t0) / 1000)}秒）。` : "今回は、根拠の確かな仮説が見つかりませんでした。集計だけ載せています。");
    renderInsights();
  } catch (e) {
    insMsg(String(e?.message || e).slice(0, 160));
  } finally {
    insRunning = false; busy = false;
    if (NATIVE) ManabuNative.busy(false);
    renderChat();
  }
}
const VERD = { yes: "当たってる", no: "違う", hold: "保留" };
function renderInsights() {
  const r = insights.at(-1), older = insights.slice(0, -1).reverse();
  const st = r?.st;
  const bars = st ? `<div class="insbars">${st.tod.map(([k, v]) => `<span><i style="height:${Math.round(100 * v / Math.max(1, st.n))}%"></i><small>${k}</small></span>`).join("")}</div>` : "";
  const hyp = (h, rid) => `<div class="hyp" data-r="${esc(rid)}" data-h="${esc(h.id)}"><h3>${esc(h.title)} <small>確からしさ：${esc(h.conf)}</small></h3><p>${esc(h.body)}</p>${h.quotes.map((q) => `<blockquote>${esc(q)}</blockquote>`).join("")}<p class="q">自分に聞いてみる：${esc(h.question)}</p><div class="row">${Object.entries(VERD).map(([k, t]) => `<button type="button" class="chip" data-v="${k}" aria-pressed="${h.v === k}">${t}</button>`).join("")}</div></div>`;
  $("insOut").innerHTML = r ? `<p class="hint">${new Date(r.at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}に作成（${esc(r.model)}・${r.sec}秒）</p>
    <h3 class="insh">数えて分かったこと</h3>${bars}<p class="insstats">${esc(r.statsText)}</p>
    <h3 class="insh">気づきの仮説</h3>${r.hyps.length ? r.hyps.map((h) => hyp(h, r.id)).join("") : '<p class="hint">今回は、根拠の確かな仮説はありませんでした。</p>'}
    ${r.care ? '<p class="hint care">つらさや疲れを表す言葉が多めでした。しんどい日が続くときは、信頼できる人や専門の相談窓口に話すことも選択肢に入れてください。</p>' : ""}
    <details class="team"><summary>相談チームのメモ（②③⑤の原文）</summary><p>${esc(r.teamMemo)}</p></details>
    ${older.length ? `<details class="team"><summary>前のレポート（${older.length}件）</summary>${older.map((o) => `<p><b>${new Date(o.at).toLocaleDateString("ja-JP")}</b>${esc(o.hyps.map((h) => `・${h.title}${h.v ? `（${VERD[h.v]}）` : ""}`).join("\n") || "仮説なし")}</p>`).join("")}</details>` : ""}
    <div class="row"><button class="ghost" id="insDel" type="button">気づきレポートをすべて消す</button></div>`
    : `<p class="hint">まだありません。会話が${INS_MIN}回くらいたまったら「今すぐ作る」を押してください（いま${tlog.length}回）。</p>`;
}
$("insOut").addEventListener("click", (e) => {
  if (e.target.id === "insDel") { insights = []; saveInsights(); renderInsights(); insMsg("気づきレポートを消しました。"); return; }
  const b = e.target.closest("[data-v]"), box = b?.closest(".hyp");
  if (!box) return;
  const h = insights.find((r) => r.id === box.dataset.r)?.hyps.find((x) => x.id === box.dataset.h);
  if (!h) return;
  h.v = h.v === b.dataset.v ? undefined : b.dataset.v;
  saveInsights(); renderInsights();
  insMsg(h.v === "yes" ? "ふだんの返事で、そっと活かします。" : h.v === "no" ? "この見立ては、今後のレポートで繰り返しません。" : "");
});
$("insBtn").addEventListener("click", () => runInsight(false));
$("insAuto").checked = ls.get("manabu.insAuto", true);
$("insAuto").addEventListener("change", (e) => ls.set("manabu.insAuto", e.target.checked));
$("insDeep").checked = !!ls.get("manabu.insDeep", false);
$("insDeep").addEventListener("change", (e) => ls.set("manabu.insDeep", e.target.checked));
// 週に1回、充電中で、新しい会話が十分たまっていて、AIが空いているときだけ自動で作る
async function maybeAutoInsight() {
  if (!ls.get("manabu.insAuto", true) || !engine || busy || insRunning) return;
  if (Date.now() - ls.get("manabu.insAt", 0) < 7 * 86400e3) return;
  if (tlog.filter((x) => x.u).length - ls.get("manabu.insN", 0) < INS_MIN) return;
  try { const bt = await navigator.getBattery?.(); if (!bt?.charging) return; } catch { return; }
  runInsight(true);
}
renderInsights();

/* ---------- 仮のAI（?mock で画面確認用） ---------- */
function mockEngine() {
  return {
    unload: async () => {},
    chat: { completions: { create: async (req) => {
      if (req.response_format) {
        const sc = JSON.parse(req.response_format.schema), pr = sc.properties || {}, last = req.messages.at(-1).content;
        const lines = (req.messages[0].content.match(/^\[[^\]]+\] (.+)$/gm) || []).map((l) => l.replace(/^\[[^\]]+\] /, ""));
        if (pr.patterns) return { choices: [{ message: { content: JSON.stringify({ patterns: [{ 見立て: "仕事の話に何度も戻ってくる", 引用: [lines[0] || ""] }, { 見立て: "夜に迷いが増える", 引用: [lines[1] || ""] }] }) } }] };
        if (pr.items) { const key = Object.keys(pr.items.items.properties).find((k) => k !== "n"); return { choices: [{ message: { content: JSON.stringify({ items: [{ n: 1, [key]: "（仮）" + key }, { n: 2, [key]: "（仮）" + key }] }) } }] }; }
        if (pr.hyps) return { choices: [{ message: { content: JSON.stringify({ hyps: [
          { title: "仕事のことが頭から離れないのかもしれない", body: "（仮）説明", quotes: [lines[0] || "", "存在しない発言です"], conf: "中", question: "（仮）質問" },
          { title: "作り話の仮説", body: "引用が実在しない", quotes: ["どこにもない文章"], conf: "高", question: "？" } ] }) } }] };
        if (pr.選択肢) return { choices: [{ message: { content: JSON.stringify({ 論点: "転職するかどうか", 選択肢: ["転職する", "今の会社に残る"], 前提: ["今の不満が一時的か"], 確認したいこと: "" }) } }] };
        if (pr.立場) return { choices: [{ message: { content: JSON.stringify({ 立場: /③リスク/.test(last) ? "今の会社に残る" : "転職する", 確信度: "中", 根拠: "（仮）根拠です", 前提: "（仮）前提です" }) } }] };
        if (pr.evals) return { choices: [{ message: { content: JSON.stringify({ evals: pr.evals.items.properties.role.enum.map((r, i) => ({ role: r, score: 3 + (i % 3), lesson: "（仮）具体例を入れる" })) }) } }] };
        const u = req.messages[0].content.split("ユーザーの発言: ").pop();
        const f = /猫/.test(u) ? [{ line: "likes", text: "猫が好き", short: "猫好き" }] : /エンジニア|仕事/.test(u) ? [{ line: "work", text: "エンジニアとして働いている", short: "エンジニア" }] : [];
        return { choices: [{ message: { content: JSON.stringify({ facts: f }) } }] };
      }
      if (/壊れて/.test(req.messages.at(-1)?.content || "")) throw new Error("The current Object has already been disposed");
      if (!req.stream) return { choices: [{ message: { content: "（仮の要約）ユーザーは猫が好きで、エンジニアとして働いている。最近は登山にはまっている。" } }] };
      const txt = "（仮のAIの返事です）なるほど、覚えておきますね。ほかにも好きなことはありますか？";
      return (async function* () { for (const ch of txt) { await new Promise((r) => setTimeout(r, 5)); yield { choices: [{ delta: { content: ch } }] }; } })();
    } } },
  };
}

/* ---------- 起動 ---------- */
renderMemories();
if (NATIVE) {
  // アプリ版では使わない設定（GPUまわり）を隠す
  $("f32").closest("label").hidden = true; $("f32Note").hidden = true;
  $("setupNote").textContent = "初回だけAI本体をダウンロードします（Wi-Fi推奨）。AIはこのスマホの中だけで動き、画面を閉じても返事作りを続けます。";
}
fillModelSelects();
learnUI();
renderChat();
renderAll();
route();
(async () => {
  const ok = await checkGPU();
  fillModelSelects();
  if (!ok) {
    $("setupNote").textContent = "このブラウザではAIを動かせません（WebGPUに対応していません）。Androidの最新のChromeで開いてください。";
    $("loadBtn").disabled = true;
    setState("この端末では動きません");
    $("setup").hidden = false;
    return;
  }
  // 以前ダウンロードしたAIがあれば自動で読み込む
  const ready = ls.get("manabu.ready", "");
  if (ready && usableModels().some((m) => m.base === ready)) {
    let cached = MOCK;
    try { if (NATIVE) cached = ManabuNative.hasModel(ready); else if (!MOCK) cached = await webllm.hasModelInCache(modelId(modelOf(ready)), APP_CONFIG); } catch {}
    if (cached) loadModel(ready);
  }
})();
// 以前の版で使っていた AI（Qwen3.5 / Gemma 4 / Ministral 3）のダウンロード済みデータを一度だけ片付ける
(async () => {
  if (MOCK || ls.get("manabu.cleaned.v1", false) || !("caches" in self)) return;
  try {
    let n = 0;
    for (const key of await caches.keys()) {
      const c = await caches.open(key);
      for (const req of await c.keys()) if (/Qwen3\.5|gemma-4-E|Ministral-3/i.test(req.url)) { await c.delete(req); n++; }
    }
    ls.set("manabu.cleaned.v1", true);
    if (n) console.log("removed old model files:", n);
  } catch {}
})();
if ("serviceWorker" in navigator && !MOCK && !NATIVE) navigator.serviceWorker.register("sw.js").catch(() => {});
