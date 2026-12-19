// One-off helper: render icon.svg to a transparent 1024x1024 PNG using Electron's Chromium canvas.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-sandbox');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 100, height: 100, show: false, webPreferences: { offscreen: true } });
  const svg = fs.readFileSync(path.join(__dirname, 'icon.svg'), 'utf8');
  const html = `<!DOCTYPE html><html><body><script>
    const svgText = ${JSON.stringify(svg)};
    const size = 1024;
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = size; c.height = size;
      const ctx = c.getContext('2d');
      ctx.clearRect(0,0,size,size);
      ctx.drawImage(img, 0, 0, size, size);
      window.__png = c.toDataURL('image/png').split(',')[1];
    };
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgText)));
  </script></body></html>`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  let png = null;
  for (let i = 0; i < 40 && !png; i++) {
    png = await win.webContents.executeJavaScript('window.__png || null').catch(() => null);
    if (!png) await new Promise((r) => setTimeout(r, 100));
  }
  if (!png) throw new Error('canvas export failed');
  fs.writeFileSync(path.join(__dirname, 'icon.png'), Buffer.from(png, 'base64'));
  console.log('WROTE icon.png bytes=', fs.statSync(path.join(__dirname, 'icon.png')).size);
  app.quit();
});
