'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const FRESHNESS_WINDOW_MS = 180 * 1000;

function getAgentStateFilePath() {
  return path.join(os.homedir(), '.coding-agent-pet', 'agents.json');
}

function readExternalAgentState(sampledAt) {
  const stateFilePath = getAgentStateFilePath();

  if (!fs.existsSync(stateFilePath)) {
    return [];
  }

  try {
    const rawState = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
    const entries = Array.isArray(rawState) ? rawState : rawState.agents;

    if (!Array.isArray(entries)) {
      return [];
    }

    return entries
      .map((entry) => {
        const status = String(entry?.status || '').toLowerCase();
        const updatedAtValue = entry?.updatedAt || entry?.updated_at || entry?.sampledAt;
        const updatedAt = typeof updatedAtValue === 'number'
          ? updatedAtValue
          : Date.parse(updatedAtValue);
        const isFresh = !Number.isFinite(updatedAt)
          || Math.abs(sampledAt - updatedAt) <= FRESHNESS_WINDOW_MS;
        const isActive = ['active', 'busy', 'running', 'working'].includes(status);

        if (!isFresh || !isActive) {
          return null;
        }

        const key = String(entry?.id || entry?.key || entry?.name || 'external-agent')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'external-agent';

        return {
          key,
          name: String(entry?.name || entry?.label || key),
          activeTasks: Math.max(1, Number(entry?.taskCount || entry?.activeTasks || 1)),
          tasks: Array.isArray(entry?.tasks)
            ? entry.tasks.map((task, index) => ({
              id: String(task?.id || `${key}-${index}`),
              kind: String(task?.kind || 'external'),
              title: String(task?.title || task?.name || 'External task'),
              detail: String(task?.detail || task?.description || ''),
              updatedAt: Number(task?.updatedAt || updatedAt || sampledAt)
            }))
            : [],
          sources: ['state-file']
        };
      })
      .filter(Boolean);
  } catch (error) {
    console.error('Failed to read external coding agent state file', error);
    return [];
  }
}

module.exports = {
  getAgentStateFilePath,
  readExternalAgentState
};
