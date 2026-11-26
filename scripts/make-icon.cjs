/* Draws build/icon.png (512 px) from the jar logo. Run: npm run icon */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 30 30">
<rect x="0.5" y="0.5" width="29" height="29" rx="7" fill="#FFF6EE"/>
<rect x="8" y="4" width="14" height="4.2" rx="1.8" fill="#1F2230"/>
<path d="M6 11a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v12.5a3.5 3.5 0 0 1-3.5 3.5h-11A3.5 3.5 0 0 1 6 23.5z" fill="#F2683C" stroke="#1F2230" stroke-width="1.4"/>
<rect x="10" y="14" width="10" height="2.8" rx="1.4" fill="#FFF6EE"/>
<rect x="10" y="19.5" width="6.5" height="2.8" rx="1.4" fill="#FFF6EE"/>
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
