'use strict';

// Throwaway visual check: render panel.html with fake data and capture a PNG.
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

app.setPath('userData', '/tmp/pet-capture-data');
app.disableHardwareAcceleration();

const fakeStatus = {
  taskCount: 3,
  waitingCount: 1,
  sampledAt: Date.now(),
  agents: [
    {
      key: 'kimi-code',
      name: 'Kimi Code',
      activeTasks: 2,
      waitingTasks: 1,
      tasks: [
        { id: 't1', title: '基于agent-desktop-pet，重构一个桌宠系统', detail: '/Users/moonshot/打满额度 · pid 33237 · cpu 9.8%', waiting: true },
        { id: 't2', title: '翻译 landing page 到中文', detail: '/Users/moonshot/content-i18n · pid 40120 · cpu 3.2%' }
      ],
      idleTasks: [
        { id: 't3', title: 'Kimi Code CLI idle', detail: '/Users/moonshot/learnkimi · pid 30001 · cpu 0.0% · idle' }
      ]
    },
    {
      key: 'codex',
      name: 'Codex',
      activeTasks: 1,
      tasks: [
        { id: 't4', title: 'Fix flaky test in CI pipeline', detail: '/Users/moonshot/video-mvp' }
      ],
      idleTasks: []
    }
  ]
};

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 380,
    height: 460,
    show: false,
    transparent: true,
    frame: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'src', 'preload.js'),
      offscreen: true
    }
  });

  await win.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'panel.html'));
  await new Promise((resolve) => setTimeout(resolve, 400));
  win.webContents.send('agent-state', fakeStatus);
  await new Promise((resolve) => setTimeout(resolve, 400));

  const image = await win.webContents.capturePage();
  fs.writeFileSync('/tmp/pet_panel.png', image.toPNG());
  console.log('captured /tmp/pet_panel.png');
  app.quit();
});
