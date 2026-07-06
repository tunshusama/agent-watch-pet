'use strict';

const badge = document.getElementById('badge');
const face = document.getElementById('face');
const orbitDots = Array.from(document.querySelectorAll('#orbit .dot'));

const MAX_ORBIT_DOTS = orbitDots.length;
const KNOWN_PACKS = ['classic', 'pixel'];
const STATES = ['rest', 'working', 'swarm', 'waiting', 'done'];

// The expression pack is chosen by the main process and passed via ?pack=.
const requestedPack = new URLSearchParams(window.location.search).get('pack');
const pack = KNOWN_PACKS.includes(requestedPack) ? requestedPack : 'classic';
document.body.classList.add(`pack-${pack}`);

function setState(state) {
  STATES.forEach((name) => {
    document.body.classList.toggle(`state-${name}`, name === state);
  });
}

function applyStatus(status) {
  const taskCount = Number(status?.taskCount || 0);
  const waitingCount = Number(status?.waitingCount || 0);
  const hasRecentCompletion = taskCount === 0 && Boolean(status?.completion);

  let state = 'rest';
  if (waitingCount > 0) {
    state = 'waiting';
  } else if (hasRecentCompletion) {
    state = 'done';
  } else if (taskCount === 1) {
    state = 'working';
  } else if (taskCount > 1) {
    state = 'swarm';
  }

  setState(state);

  if (state === 'waiting') {
    badge.textContent = '!';
  } else if (state === 'done') {
    badge.textContent = 'Done';
  } else if (taskCount > 0) {
    badge.textContent = String(taskCount);
  } else {
    badge.textContent = '';
  }

  const visibleDots = state === 'swarm' ? Math.min(taskCount, MAX_ORBIT_DOTS) : 0;
  orbitDots.forEach((dot, index) => {
    dot.style.display = index < visibleDots ? 'block' : 'none';
  });
}

face.addEventListener('click', () => {
  window.petAPI.togglePanel();
});

window.petAPI.onAgentState(applyStatus);
