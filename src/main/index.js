'use strict';

const { app, ipcMain } = require('electron');

const {
  createPetWindow,
  togglePanel,
  hidePanel,
  togglePetVisibility,
  broadcastAgentState
} = require('./windows');
const { createTray } = require('./tray');
const { startPoller, stopPoller } = require('./poller');

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
}

app.on('second-instance', () => {
  const petWindow = createPetWindow();
  petWindow.show();
});

app.whenReady().then(() => {
  if (process.platform === 'darwin') {
    app.dock?.hide();
  }

  createPetWindow();
  createTray({
    onTogglePet: () => togglePetVisibility(),
    onOpenPanel: () => togglePanel(),
    onQuit: () => app.quit()
  });

  ipcMain.on('toggle-panel', () => togglePanel());
  ipcMain.on('hide-panel', () => hidePanel());
  ipcMain.on('quit-app', () => app.quit());

  startPoller(broadcastAgentState);
});

app.on('window-all-closed', () => {
  // Keep the app alive in the tray even with all windows closed.
});

app.on('before-quit', () => {
  stopPoller();
});
