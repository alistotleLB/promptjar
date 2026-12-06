/* The only bridge between the page and the computer. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('promptjar', {
  load: () => ipcRenderer.invoke('pj:load'),
  save: library => ipcRenderer.invoke('pj:save', library),
  exportBackup: library => ipcRenderer.invoke('pj:export', library),
  importBackup: () => ipcRenderer.invoke('pj:import'),
  showDataFolder: () => ipcRenderer.send('pj:show-folder'),
  showAbout: () => ipcRenderer.send('pj:about'),
  openAppPage: () => ipcRenderer.send('pj:open-app-page'),
  tourDue: () => ipcRenderer.invoke('pj:tour-due'),
  keepCopy: () => ipcRenderer.invoke('pj:keep-copy'),
  restoreImages: token => ipcRenderer.invoke('pj:restore-images', String(token)),
  restoreCancel: () => ipcRenderer.send('pj:restore-cancel'),
  repoInfo: text => ipcRenderer.invoke('pj:repo-info', String(text)),
  openRepo: (owner, repo) => ipcRenderer.send('pj:open-repo', String(owner), String(repo)),
  siteInfo: text => ipcRenderer.invoke('pj:site-info', String(text)),
  clipboardLink: () => ipcRenderer.invoke('pj:clipboard-link'),
  openSite: url => ipcRenderer.send('pj:open-site', String(url)),
  itemMenu: items => ipcRenderer.invoke('pj:item-menu', items),
  bookmarkProfiles: () => ipcRenderer.invoke('pj:bookmark-profiles'),
  bookmarkFolders: id => ipcRenderer.invoke('pj:bookmark-folders', String(id)),
  closeOk: () => ipcRenderer.send('pj:close-ok'),
  closeCancel: () => ipcRenderer.send('pj:close-cancel'),
  version: ipcRenderer.sendSync('pj:version-sync'),
  testRun: ipcRenderer.sendSync('pj:test-sync') === true,
  /* theme: 'system' | 'light' | 'dark' */
  getTheme: () => ipcRenderer.invoke('pj:get-theme'),
  setTheme: t => ipcRenderer.invoke('pj:set-theme', String(t)),
  onThemeChanged: cb => ipcRenderer.on('pj:theme-changed', (e, t) => cb(String(t))),
  onMenu: cb => ipcRenderer.on('pj:menu', (e, cmd) => cb(String(cmd))),
  /* PromptJar's own dialogs (About, updates) asked by the main process; answer with the chosen button id or null */
  onDialog: cb => ipcRenderer.on('pj:dialog', (e, spec) => cb(spec)),
  onDialogProgress: cb => ipcRenderer.on('pj:dialog-progress', (e, pct) => cb(Number(pct))),
  /* the update line in About: { state, version?, percent? } */
  onUpdateStatus: cb => ipcRenderer.on('pj:update-status', (e, st) => cb(st && typeof st === 'object' ? { state: String(st.state || ''), version: st.version ? String(st.version) : '', percent: Number(st.percent) || 0 } : null)),
  answerDialog: (id, choice) => ipcRenderer.send('pj:dialog-answer', Number(id), choice == null ? null : String(choice)),
  /* mode: 'close' (the window wants to close) or 'now' (Windows is shutting down: just save) */
  onFlush: cb => ipcRenderer.on('pj:flush', (e, mode) => { if (mode === 'close') ipcRenderer.send('pj:flush-ack'); cb(mode === 'close' ? 'close' : 'now'); }),
});
