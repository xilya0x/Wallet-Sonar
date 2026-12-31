const { app, BrowserWindow, shell } = require('electron');
const path = require('path');

const smoke = process.argv.includes('--smoke');
const external = (url) => { if (/^https:\/\//i.test(url)) shell.openExternal(url); };

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1200, height: 850, show: !smoke, autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png') });
  win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); external(url); } });
  await win.loadFile(path.join(__dirname, 'wallet-sonar.html'));
  if (smoke) {
    const ok = await win.webContents.executeJavaScript("typeof document.querySelector('input') === 'object' && !!document.querySelector('input')");
    console.log(ok ? 'smoke ok' : 'smoke failed');
    app.exit(ok ? 0 : 1);
  }
});
app.on('window-all-closed', () => app.quit());
