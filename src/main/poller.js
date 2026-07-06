'use strict';

const { Notification } = require('electron');

const { sampleAgentStatus } = require('../detect');

const POLL_INTERVAL_MS = 3000;

let timer = null;
const notifiedCompletions = new Set();
let waitingNotified = false;

function notify(title, body) {
  if (Notification.isSupported()) {
    new Notification({ title, body }).show();
  }
}

// Notify once per agent completion (agents finish independently), and once
// per "someone is blocked waiting for approval" episode.
function maybeNotify(status) {
  (status.completions || []).forEach((completion) => {
    const dedupeKey = `${completion.key}:${completion.completedAt}`;
    if (notifiedCompletions.has(dedupeKey)) {
      return;
    }
    notifiedCompletions.add(dedupeKey);
    notify('Coding agent finished', `${completion.name} completed its work.`);
  });

  if (notifiedCompletions.size > 100) {
    notifiedCompletions.clear();
  }

  const waitingCount = Number(status.waitingCount || 0);
  if (waitingCount > 0 && !waitingNotified) {
    waitingNotified = true;
    const waitingNames = (status.agents || [])
      .filter((agent) => agent.waitingTasks > 0)
      .map((agent) => agent.name)
      .join(', ') || 'Coding agent';
    notify('Coding agent needs you', `${waitingNames} is waiting for your approval.`);
  } else if (waitingCount === 0) {
    waitingNotified = false;
  }
}

function startPoller(broadcast) {
  if (timer) {
    return;
  }

  const tick = async () => {
    try {
      const status = await sampleAgentStatus();
      maybeNotify(status);
      broadcast(status);
    } catch (error) {
      console.error('Agent status poll failed', error);
    }
  };

  tick();
  timer = setInterval(tick, POLL_INTERVAL_MS);
}

function stopPoller() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

module.exports = {
  startPoller,
  stopPoller
};
