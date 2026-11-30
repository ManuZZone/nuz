const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  ...(process.argv.includes('--workspace-dev-installer') ? {
    openInstaller: () => ipcRenderer.invoke('open-installer'),
  } : {}),
  chooseRepositories: () => ipcRenderer.invoke('choose-repositories'),
  captureWindow: () => ipcRenderer.invoke('capture-window'),
  onCaptureRequested: callback => {
    const listener = () => callback();
    ipcRenderer.on('capture-region-requested', listener);
    return () => ipcRenderer.removeListener('capture-region-requested', listener);
  },
  saveImage: bytes => ipcRenderer.invoke('save-image', bytes),
});
