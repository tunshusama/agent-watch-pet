'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const CODEX_ACTIVITY_WINDOW_SECONDS = 180;

function getCodexStateDatabasePath() {
  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  return path.join(codexHome, 'state_5.sqlite');
}

function getCodexRecentTasks(sampledAt = Date.now()) {
  const databasePath = getCodexStateDatabasePath();

  if (!fs.existsSync(databasePath)) {
    return [];
  }

  let database = null;

  try {
    const { DatabaseSync } = require('node:sqlite');
    database = new DatabaseSync(databasePath, { readonly: true });

    const cutoff = Math.floor(sampledAt / 1000) - CODEX_ACTIVITY_WINDOW_SECONDS;
    const rows = database
      .prepare(`
        SELECT id, title, preview, first_user_message, cwd, model, updated_at, updated_at_ms
        FROM threads
        WHERE archived = 0
          AND updated_at >= ?
        ORDER BY COALESCE(updated_at_ms, updated_at * 1000) DESC
        LIMIT 30
      `)
      .all(cutoff);

    return rows.map((row) => ({
      id: row.id,
      kind: 'thread',
      title: String(row.title || row.preview || row.first_user_message || 'Untitled Codex thread')
        .replace(/\s+/g, ' ')
        .trim(),
      detail: row.cwd ? String(row.cwd) : '',
      model: row.model ? String(row.model) : '',
      updatedAt: Number(row.updated_at_ms || row.updated_at * 1000 || sampledAt)
    }));
  } catch (error) {
    console.error('Failed to read Codex task details from .codex/state_5.sqlite', error);
    return [];
  } finally {
    database?.close();
  }
}

module.exports = {
  CODEX_ACTIVITY_WINDOW_SECONDS,
  getCodexRecentTasks
};
