'use strict';

const path = require('path');
const { BrowserWindow, screen } = require('electron');

const PET_WINDOW_SIZE = { width: 170, height: 190 };
const PANEL_WINDOW_SIZE = { width: 380, height: 460 };
const PET_MARGIN = { right: 36, bottom: 12 };

// Expression packs live in pet.css as body.pack-<name> scopes; one is picked
// at random on every launch.
const EXPRESSION_PACKS = ['classic', 'pixel'];

let petWindow = null;
let panelWindow = null;

function getPreloadPath() {
  return path.join(__dirname, '..', 'preload.js');
}

function createPetWindow() {
  if (petWindow && !petWindow.isDestroyed()) {
    return petWindow;
  }

  const workArea = screen.getPrimaryDisplay().workArea;
  petWindow = new BrowserWindow({
    width: PET_WINDOW_SIZE.width,
    height: PET_WINDOW_SIZE.height,
    x: workArea.x + workArea.width - PET_WINDOW_SIZE.width - PET_MARGIN.right,
    y: workArea.y + workArea.height - PET_WINDOW_SIZE.height - PET_MARGIN.bottom,
    transparent: true,
    frame: false,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    focusable: true,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  petWindow.setAlwaysOnTop(true, 'screen-saver');
  petWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  const pack = EXPRESSION_PACKS[Math.floor(Math.random() * EXPRESSION_PACKS.length)];
  console.log(`[agent-watch-pet] expression pack: ${pack}`);
  petWindow.loadFile(path.join(__dirname, '..', 'renderer', 'pet.html'), {
    query: { pack }
  });

  petWindow.on('closed', () => {
    petWindow = null;
  });

  return petWindow;
}

function createPanelWindow() {
  if (panelWindow && !panelWindow.isDestroyed()) {
    return panelWindow;
  }

  panelWindow = new BrowserWindow({
    width: PANEL_WINDOW_SIZE.width,
    height: PANEL_WINDOW_SIZE.height,
    show: false,
    transparent: true,
    frame: false,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  panelWindow.setAlwaysOnTop(true, 'screen-saver');
  panelWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  panelWindow.loadFile(path.join(__dirname, '..', 'renderer', 'panel.html'));

  panelWindow.on('blur', () => {
    if (panelWindow && !panelWindow.isDestroyed()) {
      panelWindow.hide();
    }
  });

  panelWindow.on('closed', () => {
    panelWindow = null;
  });

  return panelWindow;
}

function positionPanelNearPet() {
  if (!panelWindow || !petWindow) {
    return;
  }

  const petBounds = petWindow.getBounds();
  const display = screen.getDisplayMatching(petBounds);
  const workArea = display.workArea;

  let x = petBounds.x + petBounds.width - PANEL_WINDOW_SIZE.width;
  let y = petBounds.y - PANEL_WINDOW_SIZE.height - 8;

  if (y < workArea.y) {
    y = petBounds.y + petBounds.height + 8;
  }

  x = Math.min(Math.max(x, workArea.x + 8), workArea.x + workArea.width - PANEL_WINDOW_SIZE.width - 8);
  y = Math.min(Math.max(y, workArea.y + 8), workArea.y + workArea.height - PANEL_WINDOW_SIZE.height - 8);

  panelWindow.setPosition(Math.round(x), Math.round(y));
}

function togglePanel() {
  const panel = createPanelWindow();

  if (panel.isVisible()) {
    panel.hide();
    return;
  }

  positionPanelNearPet();
  panel.show();
}

function hidePanel() {
  if (panelWindow && !panelWindow.isDestroyed() && panelWindow.isVisible()) {
    panelWindow.hide();
  }
}

function togglePetVisibility() {
  const pet = createPetWindow();

  if (pet.isVisible()) {
    pet.hide();
  } else {
    pet.show();
  }
}

function broadcastAgentState(status) {
  [petWindow, panelWindow].forEach((win) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('agent-state', status);
    }
  });
}

function getPetWindow() {
  return petWindow;
}

module.exports = {
  createPetWindow,
  createPanelWindow,
  togglePanel,
  hidePanel,
  togglePetVisibility,
  broadcastAgentState,
  getPetWindow
};
