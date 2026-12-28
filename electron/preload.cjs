/* The only bridge between the page and the computer. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('promptjar', {
  load: () => ipcRenderer.invoke('pj:load'),
  save: (library, opts) => ipcRenderer.invoke('pj:save', library, { force: !!(opts && opts.force), onScreen: opts && opts.onScreen }),
  /* the library file changed somewhere else and the user picked that version */
  takeOther: library => ipcRenderer.invoke('pj:take-other', library),
  exportBackup: library => ipcRenderer.invoke('pj:export', library),
  importBackup: () => ipcRenderer.invoke('pj:import'),
  showDataFolder: () => ipcRenderer.invoke('pj:show-folder'),
  showAbout: () => ipcRenderer.send('pj:about'),
  openAppPage: () => ipcRenderer.invoke('pj:open-app-page'),
  setAutoUpdate: on => ipcRenderer.invoke('pj:set-auto-update', on === true),
  tourDue: () => ipcRenderer.invoke('pj:tour-due'),
  keepCopy: () => ipcRenderer.invoke('pj:keep-copy'),
  restoreImages: token => ipcRenderer.invoke('pj:restore-images', String(token)),
  restoreCancel: () => ipcRenderer.send('pj:restore-cancel'),
  repoInfo: text => ipcRenderer.invoke('pj:repo-info', String(text)),
  /* the two "open" calls answer whether Windows accepted it */
  openRepo: (owner, repo) => ipcRenderer.invoke('pj:open-repo', String(owner), String(repo)),
  /* background: the bookmark fill-in, which a form's own lookup never stops */
  siteInfo: (text, background) => ipcRenderer.invoke('pj:site-info', String(text), background === true),
  cancelLookup: () => ipcRenderer.send('pj:cancel-lookup'),
  clipboardLink: () => ipcRenderer.invoke('pj:clipboard-link'),
  openSite: url => ipcRenderer.invoke('pj:open-site', String(url)),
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
  dialogShown: id => ipcRenderer.send('pj:dialog-shown', Number(id)),
  /* something went wrong outside the page (a setting that couldn't be saved): shown as a message */
  onProblem: cb => ipcRenderer.on('pj:problem', (e, msg) => cb(String(msg))),
  answerDialog: (id, choice) => ipcRenderer.send('pj:dialog-answer', Number(id), choice == null ? null : String(choice)),
  /* mode: 'close' (the window wants to close) or 'now' (Windows is shutting down: just save) */
  onFlush: cb => ipcRenderer.on('pj:flush', (e, mode) => { if (mode === 'close') ipcRenderer.send('pj:flush-ack'); cb(mode === 'close' ? 'close' : 'now'); }),
});
