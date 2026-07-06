'use strict';

const { Notification } = require('electron');

const { sampleAgentStatus } = require('../detect');

const POLL_INTERVAL_MS = 3000;

let timer = null;
let lastNotifiedCompletionAt = 0;

function maybeNotifyCompletion(completion) {
  if (!completion || completion.completedAt === lastNotifiedCompletionAt) {
    return;
  }

  lastNotifiedCompletionAt = completion.completedAt;

  if (!Notification.isSupported()) {
    return;
  }

  const previousNames = completion.previousAgents?.map((agent) => agent.name).join(', ') || 'Coding agent';
  new Notification({
    title: 'Coding agent finished',
    body: `${previousNames} completed its work.`
  }).show();
}

function startPoller(broadcast) {
  if (timer) {
    return;
  }

  const tick = async () => {
    try {
      const status = await sampleAgentStatus();
      maybeNotifyCompletion(status.completion);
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
