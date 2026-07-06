'use strict';

// Throwaway visual check: render pet.html in each state and capture PNGs.
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

app.setPath('userData', '/tmp/pet-capture-data');
app.disableHardwareAcceleration();

const STATES = [
  { name: 'rest', status: { taskCount: 0, completion: null } },
  { name: 'working', status: { taskCount: 1, completion: null } },
  { name: 'swarm', status: { taskCount: 3, completion: null } },
  { name: 'waiting', status: { taskCount: 1, waitingCount: 1, completion: null } },
  { name: 'done', status: { taskCount: 0, completion: { completedAt: Date.now() } } }
];

const packArg = process.argv.find((arg) => arg.startsWith('--pack='));
const pack = packArg ? packArg.split('=')[1] : 'classic';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 170,
    height: 190,
    show: false,
    transparent: true,
    frame: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'src', 'preload.js'),
      offscreen: true
    }
  });

  await win.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'pet.html'), {
    query: { pack }
  });
  await sleep(500);

  for (const state of STATES) {
    win.webContents.send('agent-state', state.status);
    await sleep(600);
    const image = await win.webContents.capturePage();
    const file = `/tmp/pet_${pack}_${state.name}.png`;
    fs.writeFileSync(file, image.toPNG());
    console.log('captured', file);
  }

  app.quit();
});
