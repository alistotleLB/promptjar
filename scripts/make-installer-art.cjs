/* Draws the NSIS installer art in build/: installerSidebar.bmp, uninstallerSidebar.bmp (164x314) and
   installerHeader.bmp (150x57), and the "Updating PromptJar" window (installing-*.bmp, see build/installing.nsh), as 24-bit BMP. Runs offscreen, no window. Run: npx electron scripts/make-installer-art.cjs */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const FONTS = path.join(__dirname, '..', 'src', 'fonts');
const url = f => 'file:///' + path.join(FONTS, f).replace(/\\/g, '/');
const OUT = path.join(__dirname, '..', 'build');

// The smiling jar of the logo (src/index.html, scripts/make-icon.cjs), without the sparkles and the tile.
const jar = (fill, w, style = '', lid = '#FFB877') => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w}" viewBox="4 8 38 38" style="${style}">
<rect x="11" y="9" width="24" height="7" rx="3" fill="${lid}"/>
<path d="M8 22a7 7 0 0 1 7-7h16a7 7 0 0 1 7 7v12a11 11 0 0 1-11 11h-8A11 11 0 0 1 8 34z" fill="${fill}"/>
<circle cx="18" cy="28" r="2.2" fill="#2A160A"/><circle cx="28" cy="28" r="2.2" fill="#2A160A"/>
<path d="M18.5 34q4.5 4 9 0" fill="none" stroke="#2A160A" stroke-width="2.6" stroke-linecap="round"/>
</svg>`;
const spark = (c, s, style) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 20 20" style="position:absolute;${style}"><path d="M10 0c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10z" fill="${c}"/></svg>`;
const dot = (c, s, style) => `<div style="position:absolute;width:${s}px;height:${s}px;border-radius:50%;background:${c};${style}"></div>`;
const small = (fill, w, style) => jar(fill, w, 'position:absolute;' + style, '#F4B98A');

const sidebar = `
<div class="art" style="width:164px;height:314px">
  ${dot('#FBE7A6', 120, 'left:22px;top:30px;opacity:.55')}
  ${small('#FDD6C4', 36, 'left:12px;top:22px;transform:rotate(-14deg)')}
  ${small('#CDEBD9', 32, 'right:12px;top:48px;transform:rotate(12deg)')}
  ${jar('#E4582A', 96, 'position:absolute;left:34px;top:76px')}
  <div class="word" style="position:absolute;left:0;right:0;top:186px;text-align:center;font-size:27px">prompt<span>jar</span></div>
  ${small('#D3E3F9', 34, 'left:16px;top:244px;transform:rotate(10deg)')}
  ${small('#E3DAF7', 30, 'right:30px;top:262px;transform:rotate(-12deg)')}
  ${small('#FBE7A6', 26, 'right:14px;top:226px;transform:rotate(16deg)')}
  ${spark('#F2683C', 16, 'left:20px;top:150px')}
  ${spark('#1F2230', 10, 'right:18px;top:132px')}
  ${spark('#F2683C', 11, 'right:60px;top:20px')}
  ${spark('#1F2230', 9, 'left:70px;top:288px')}
  ${dot('#F2683C', 6, 'left:60px;top:260px')}
</div>`;

const header = `
<div class="art" style="width:150px;height:57px">
  ${jar('#E4582A', 28, 'position:absolute;left:6px;top:14px')}
  <div class="word" style="position:absolute;left:39px;top:13px;font-size:17px;line-height:30px;white-space:nowrap">prompt<span>jar</span></div>
  ${spark('#FBE7A6', 10, 'right:4px;top:4px')}
</div>`;

// the window shown while "Restart to update" installs: the colours of the app's own dialogs, 400x150 at 100%
const installing = (dark, zoom) => `
<div class="art" style="width:400px;height:151px;zoom:${zoom};background:${dark ? '#212229' : '#FFF6EE'}">
  ${jar(dark ? '#FF7A1F' : '#E4582A', 84, 'position:absolute;left:28px;top:33px')}
  ${spark(dark ? '#FFD04F' : '#1F2230', 13, 'left:20px;top:30px')}
  ${spark(dark ? '#F4F2EF' : '#1F2230', 10, 'left:106px;top:22px')}
  <div style="position:absolute;left:134px;top:36px;font:800 23px/30px Bricolage;letter-spacing:-.4px;color:${dark ? '#F4F2EF' : '#1F2230'};white-space:nowrap">Updating PromptJar…</div>
  <div style="position:absolute;left:134px;top:70px;width:240px;font:400 15px/22px Figtree;color:${dark ? '#A9A8B0' : '#5B5E6C'}">This can take a minute.<br>PromptJar opens again by itself.</div>
</div>`;

const page = body => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Bricolage;font-weight:800;src:url('${url('bricolage-grotesque-latin-800-normal.woff2')}')}
@font-face{font-family:Figtree;font-weight:400;src:url('${url('figtree-latin-400-normal.woff2')}')}
html,body{margin:0;background:#FFF6EE}
.art{position:relative;overflow:hidden;background:#FFF6EE}
.word{font-family:Bricolage,sans-serif;font-weight:800;color:#1F2230;letter-spacing:-.5px;white-space:nowrap}
.word span{color:#F2683C}
</style></head><body>${body}</body></html>`;

// 24-bit uncompressed BMP from BGRA bitmap data: bottom-up rows, each padded to 4 bytes
function toBmp(bgra, w, h) {
  const rowSize = Math.ceil((w * 3) / 4) * 4;
  const buf = Buffer.alloc(54 + rowSize * h);
  buf.write('BM', 0);
  buf.writeUInt32LE(buf.length, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(w, 18);
  buf.writeInt32LE(h, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(rowSize * h, 34);
  buf.writeInt32LE(2835, 38);
  buf.writeInt32LE(2835, 42);
  for (let y = 0; y < h; y++) {
    const dst = 54 + (h - 1 - y) * rowSize;
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      buf[dst + x * 3] = bgra[s];
      buf[dst + x * 3 + 1] = bgra[s + 1];
      buf[dst + x * 3 + 2] = bgra[s + 2];
    }
  }
  return buf;
}

async function render(html, w, h, files) {
  const tmp = path.join(os.tmpdir(), `promptjar-art-${process.pid}-${w}.html`);
  fs.writeFileSync(tmp, html);
  const win = new BrowserWindow({ width: 800, height: 400, show: false, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  await win.loadFile(tmp);
  await win.webContents.executeJavaScript('document.fonts.load("800 20px Bricolage").then(() => document.fonts.ready)');
  await new Promise(r => setTimeout(r, 400));
  let img = await win.webContents.capturePage({ x: 0, y: 0, width: w, height: h });
  const size = img.getSize();
  if (size.width !== w || size.height !== h) img = img.resize({ width: w, height: h, quality: 'best' });
  const bmp = toBmp(img.toBitmap(), w, h);
  for (const f of files) {
    fs.writeFileSync(path.join(OUT, f), bmp);
    console.log('wrote', f, w + 'x' + h, bmp.length + ' bytes');
  }
  win.destroy();
  fs.unlinkSync(tmp);
}

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await render(page(sidebar), 164, 314, ['installerSidebar.bmp', 'uninstallerSidebar.bmp']);
  await render(page(header), 150, 57, ['installerHeader.bmp']);
  for (const theme of ['light', 'dark']) for (const pct of [100, 125, 150, 175, 200]) await render(page(installing(theme === 'dark', pct / 100)), 4 * pct, Math.ceil(1.5 * pct), [`installing-${theme}-${pct}.bmp`]);
  app.quit();
});
