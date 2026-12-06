/* Draws build/icon.png (512 px) from the smiling-jar logo in src/index.html, on a dark tile. Run: npm run icon */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

// Same shapes as the .logo svg in src/index.html; colours = dark theme --orange, --lid, --face, tile = dark --bg.
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 48 48">
<rect x="1" y="1" width="46" height="46" rx="11" fill="#16171D"/>
<g transform="translate(24 24.6) scale(.86) translate(-27.4 -23.6)">
<path d="M38.5 9.5l3-4M41 13.5l5-1M35 6.5l.5-4.5" fill="none" stroke="#FF7A1A" stroke-width="2.6" stroke-linecap="round"/>
<rect x="11" y="9" width="24" height="7" rx="3" fill="#FFB877"/>
<path d="M8 22a7 7 0 0 1 7-7h16a7 7 0 0 1 7 7v12a11 11 0 0 1-11 11h-8A11 11 0 0 1 8 34z" fill="#FF7A1A"/>
<circle cx="18" cy="28" r="2.2" fill="#2A160A"/><circle cx="28" cy="28" r="2.2" fill="#2A160A"/>
<path d="M18.5 34q4.5 4 9 0" fill="none" stroke="#2A160A" stroke-width="2.6" stroke-linecap="round"/>
</g>
</svg>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,' + encodeURIComponent(`<html><body style="margin:0;background:transparent">${SVG}</body></html>`));
  await new Promise(r => setTimeout(r, 300));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
  const out = path.join(__dirname, '..', 'build', 'icon.png');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, img.resize({ width: 512, height: 512 }).toPNG());
  console.log('wrote', out);
  app.quit();
});
