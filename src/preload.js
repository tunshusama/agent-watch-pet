'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  onAgentState: (callback) => {
    ipcRenderer.on('agent-state', (_event, status) => callback(status));
  },
  togglePanel: () => ipcRenderer.send('toggle-panel'),
  hidePanel: () => ipcRenderer.send('hide-panel'),
  quit: () => ipcRenderer.send('quit-app')
});
