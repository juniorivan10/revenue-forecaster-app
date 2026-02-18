const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  runForecast: (options) => ipcRenderer.invoke('run-forecast', options),
  selectOutputFolder: () => ipcRenderer.invoke('select-output-folder'),
  getDefaultOutputDir: () => ipcRenderer.invoke('get-default-output-dir'),
  saveCSV: (content, defaultName) => ipcRenderer.invoke('save-csv', content, defaultName)
});
