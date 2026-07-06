'use strict';

const { Tray, Menu, nativeImage } = require('electron');

let tray = null;

// Draw a filled blue ball into a raw BGRA bitmap so we need no image assets.
function createBallTrayIcon(size = 22) {
  const buffer = Buffer.alloc(size * size * 4, 0);
  const center = (size - 1) / 2;
  const radius = size / 2 - 2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const distance = Math.hypot(x - center, y - center);

      if (distance > radius + 0.5) {
        continue;
      }

      const alpha = distance > radius - 0.5
        ? Math.round(255 * (radius + 0.5 - distance))
        : 255;
      const offset = (y * size + x) * 4;
      buffer[offset] = 255; // B
      buffer[offset + 1] = 122; // G
      buffer[offset + 2] = 43; // R
      buffer[offset + 3] = alpha; // A
    }
  }

  return nativeImage.createFromBitmap(buffer, { width: size, height: size });
}

function createTray({ onTogglePet, onOpenPanel, onQuit }) {
  if (tray) {
    return tray;
  }

  tray = new Tray(createBallTrayIcon());
  tray.setToolTip('Agent Pet');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示 / 隐藏小球', click: onTogglePet },
    { label: '打开任务面板', click: onOpenPanel },
    { type: 'separator' },
    { label: '退出', click: onQuit }
  ]));

  return tray;
}

module.exports = {
  createTray
};
