// composite.html を開いて画像に保存する。使い方: node shot.js 出力.png "composite.html?f=名前" 幅 高さ
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const srv = http.createServer((q, s) => {
  const f = path.join(__dirname, decodeURIComponent(q.url.split('?')[0]));
  const t = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream';
  let d; try { d = fs.readFileSync(f); } catch (e) { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'content-type': t }); s.end(d);
}).listen(8765, async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: +(process.argv[4] || 512), height: +(process.argv[5] || 512) } });
  p.on('pageerror', e => console.log('err', e.message));
  await p.goto('http://localhost:8765/' + process.argv[3]);
  await p.waitForFunction('window.done', null, { timeout: 60000 });
  await p.screenshot({ path: process.argv[2] });
  await b.close(); srv.close();
});
