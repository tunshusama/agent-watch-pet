'use strict';

const badge = document.getElementById('badge');
const face = document.getElementById('face');
const orbitDots = Array.from(document.querySelectorAll('#orbit .dot'));

const MAX_ORBIT_DOTS = orbitDots.length;

function applyStatus(status) {
  const taskCount = Number(status?.taskCount || 0);
  const hasRecentCompletion = taskCount === 0 && Boolean(status?.completion);

  let state = 'rest';
  if (hasRecentCompletion) {
    state = 'done';
  } else if (taskCount === 1) {
    state = 'working';
  } else if (taskCount > 1) {
    state = 'swarm';
  }

  document.body.className = `state-${state}`;

  if (state === 'done') {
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
