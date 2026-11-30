import {app, BrowserWindow, dialog, ipcMain, shell} from 'electron';
import {readFile, writeFile, mkdir, stat} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ensureRuntime, loadToolchain} from './runtime-process.js';

const directory = dirname(fileURLToPath(import.meta.url));
const project = app.isPackaged ? join(process.resourcesPath, 'application') : resolve(directory, '..');
const brand = JSON.parse(await readFile(join(project, 'brand.json'), 'utf8'));
const development = !app.isPackaged && process.argv.includes('--dev-ui');
const devInstaller = development && process.platform === 'darwin';
const installationData = process.env.WORKSPACE_DATA_DIRECTORY || join(app.getPath('appData'), brand.dataDirectory);
const runtimeData = development ? join(installationData, 'development') : installationData;
app.setName(development ? `${brand.name} Dev` : brand.name);
const userData = development ? join(runtimeData, 'browser') : runtimeData;
await mkdir(userData, {recursive: true, mode: 0o700});
app.setPath('userData', userData);
const ownsInstance = app.requestSingleInstanceLock();
let window, url;

function openWindow() {
  if (window) {window.show(); window.focus(); return;}
  window = new BrowserWindow({
    title: process.platform === 'darwin' ? ' ' : app.getName(), icon: join(project, brand.icon), width: 1440, height: 960, minWidth: 900, minHeight: 600,
    show: false, webPreferences: {
      preload: join(directory, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true,
      additionalArguments: devInstaller ? ['--workspace-dev-installer'] : [],
    },
  });
  if (process.platform === 'darwin') window.on('page-title-updated', event => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(permission === 'clipboard-sanitized-write' && new URL(details.requestingUrl).origin === url);
  });
  window.webContents.session.setPermissionCheckHandler((_contents, permission, requestingOrigin) =>
    permission === 'clipboard-sanitized-write' && requestingOrigin === url);
  window.webContents.on('will-navigate', (event, destination) => {
    if (new URL(destination).origin !== url) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(({url: destination}) => {
    const target = new URL(destination);
    if (['https:', 'http:'].includes(target.protocol)) void shell.openExternal(target.href);
    return {action: 'deny'};
  });
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.code === 'Digit4' && input.control && input.shift && !input.alt && !input.meta) {
      event.preventDefault();
      if (!input.isAutoRepeat) window.webContents.send('capture-region-requested');
    }
  });
  window.once('ready-to-show', () => {
    window?.show();
    if (development) process.send?.({type:'desktop-ready',pid:process.pid,url});
  });
  window.on('closed', () => {window = null;});
  void window.loadURL(url);
}

if (!ownsInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {if (url) openWindow();});
  app.on('activate', () => {if (url) openWindow();});
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
  if (process.platform === 'darwin') app.dock.setIcon(join(project, brand.icon));
  if (devInstaller) ipcMain.handle('open-installer', async event => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame
      || event.senderFrame.origin !== url) throw Error('The installer is only available to the Dev application window.');
    const image = join(project, 'desktop/dist', `${brand.name}-${process.arch}.dmg`);
    try {
      if (!(await stat(image)).isFile()) throw Error('The disk image is not a file.');
      const failure = await shell.openPath(image);
      if (failure) throw Error(failure);
    } catch (error) {
      await dialog.showMessageBox(window, {
        type: 'error', message: 'Could not open the installer',
        detail: error.code === 'ENOENT' ? 'Build it from the repository with node scripts/package-desktop.mjs, then try again.' : error.message,
      });
    }
  });
  ipcMain.handle('choose-repositories', async event => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame
      || new URL(event.senderFrame.url).origin !== url) throw Error('Folder selection is only available to the application window.');
    const result = await dialog.showOpenDialog(window, {title: 'Select repository folders', buttonLabel: 'Add repositories', properties: ['openDirectory', 'multiSelections']});
    return result.canceled ? [] : result.filePaths;
  });
  ipcMain.handle('capture-window', async event => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame
      || new URL(event.senderFrame.url).origin !== url) throw Error('Capture is only available to the application window.');
    return (await window.webContents.capturePage()).toDataURL();
  });
  ipcMain.handle('save-image', async (event, bytes) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame
      || new URL(event.senderFrame.url).origin !== url) throw Error('Image export is only available to the application window.');
    if (!(bytes instanceof Uint8Array) || !Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw Error('A PNG image is required.');
    const result = await dialog.showSaveDialog(window, {title: 'Save annotation', defaultPath: 'annotation.png', filters: [{name: 'PNG image', extensions: ['png']}]});
    if (result.canceled || !result.filePath) return {saved: false};
    await writeFile(result.filePath, bytes);
    return {saved: true};
  });
  try {
    if (development) {
      const {prepareDevProfile} = await import('./dev-profile.js');
      const toolchain = await prepareDevProfile({data:runtimeData,brand});
      const connection = await ensureRuntime({data:runtimeData,project,toolchain,serverFile:join(directory,'dev-runtime.js')});
      url = connection.browserUrl;
    } else {
      const toolchain = await loadToolchain(project, runtimeData);
      const connection = await ensureRuntime({data: runtimeData, project, toolchain, serverFile: join(directory, 'server.js')});
      url = connection.browserUrl;
    }
    openWindow();
  } catch (error) {
    dialog.showErrorBox(brand.name, 'The application could not start.\n\n' + error.message);
    app.quit();
  }
  }).catch(error => {dialog.showErrorBox(brand.name, error.message); app.quit();});
}
