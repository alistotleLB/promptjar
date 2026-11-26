/* The only bridge between the page and the computer. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('promptjar', {
  load: () => ipcRenderer.invoke('pj:load'),
  save: library => ipcRenderer.invoke('pj:save', library),
  exportBackup: library => ipcRenderer.invoke('pj:export', library),
  importBackup: () => ipcRenderer.invoke('pj:import'),
  showDataFolder: () => ipcRenderer.send('pj:show-folder'),
  closeOk: () => ipcRenderer.send('pj:close-ok'),
  version: ipcRenderer.sendSync('pj:version-sync'),
  onMenu: cb => ipcRenderer.on('pj:menu', (e, cmd) => cb(String(cmd))),
  onFlush: cb => ipcRenderer.on('pj:flush', () => cb()),
});
