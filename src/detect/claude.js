'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { summarizeTaskText, stripSystemBlocks, debugLog } = require('./text');

// Claude Code stores session logs under ~/.claude/projects/<munged-cwd>/*.jsonl
// where the cwd has its non-alphanumeric characters replaced with '-'.
// The logs on this machine were not rich enough to validate a reliable
// working/idle judgement, so this adapter only extracts the latest user
// prompt as the task title; activity detection stays with the CPU heuristic.

const SESSION_RESCAN_MS = 30000;
const TAIL_READ_BYTES = 64 * 1024;

// cwd -> {resolvedAt, jsonlPath, mtimeMs, title, updatedAt}
const claudeCache = new Map();

function getClaudeProjectsRoot() {
  return path.join(os.homedir(), '.claude', 'projects');
}

function mungeCwd(cwd) {
  return String(cwd || '').replace(/[^a-zA-Z0-9]/g, '-');
}

function findLatestSessionFile(cwd) {
  const projectDir = path.join(getClaudeProjectsRoot(), mungeCwd(cwd));

  if (!fs.existsSync(projectDir)) {
    return null;
  }

  let latest = null;

  fs.readdirSync(projectDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
    .forEach((entry) => {
      const jsonlPath = path.join(projectDir, entry.name);
      let stat;

      try {
        stat = fs.statSync(jsonlPath);
      } catch {
        return;
      }

      if (!latest || stat.mtimeMs > latest.mtimeMs) {
        latest = { jsonlPath, mtimeMs: stat.mtimeMs };
      }
    });

  return latest;
}

function getTextFromClaudeContent(content) {
  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .filter((part) => part?.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text)
      .join('\n');
  }

  return '';
}

// Read only the tail of the jsonl and pick the latest genuine user prompt.
function extractLatestPrompt(jsonlPath, fileSize) {
  const start = Math.max(0, fileSize - TAIL_READ_BYTES);
  const fd = fs.openSync(jsonlPath, 'r');
  let text;

  try {
    const buffer = Buffer.alloc(fileSize - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    text = buffer.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }

  const lines = text.split('\n').filter(Boolean);
  // The first line may be a partial record when we started mid-file.
  if (start > 0) {
    lines.shift();
  }

  let lastPrompt = '';
  let lastUserText = '';

  lines.forEach((line) => {
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      return;
    }

    if (record.type === 'last-prompt' && record.lastPrompt) {
      lastPrompt = stripSystemBlocks(String(record.lastPrompt));
      return;
    }

    if (record.type === 'user' && !record.isSidechain) {
      const userText = stripSystemBlocks(getTextFromClaudeContent(record.message?.content));
      if (userText.length > 4) {
        lastUserText = userText;
      }
    }
  });

  return lastPrompt || lastUserText;
}

function getLatestClaudeSessionForCwd(cwd) {
  if (!cwd) {
    return null;
  }

  try {
    const now = Date.now();
    let cache = claudeCache.get(cwd);

    if (!cache || now - cache.resolvedAt > SESSION_RESCAN_MS) {
      const latest = findLatestSessionFile(cwd);
      cache = {
        resolvedAt: now,
        jsonlPath: latest?.jsonlPath || null,
        mtimeMs: 0,
        title: '',
        updatedAt: 0
      };
      claudeCache.set(cwd, cache);
    }

    if (!cache.jsonlPath) {
      return null;
    }

    const stat = fs.statSync(cache.jsonlPath);

    if (stat.mtimeMs !== cache.mtimeMs) {
      const prompt = extractLatestPrompt(cache.jsonlPath, stat.size);
      cache.title = summarizeTaskText(prompt);
      cache.updatedAt = stat.mtimeMs;
      cache.mtimeMs = stat.mtimeMs;
    }

    if (!cache.title) {
      return null;
    }

    return {
      title: cache.title,
      detail: cwd,
      updatedAt: cache.updatedAt,
      // Not enough log evidence to judge working/waiting for Claude Code;
      // callers should fall back to the process CPU heuristic.
      isWorking: null,
      isWaiting: false
    };
  } catch (error) {
    debugLog('failed-to-read-claude-session', { cwd, error: error?.message || String(error) });
    claudeCache.delete(cwd);
    return null;
  }
}

function pruneClaudeCaches(activeCwds) {
  const keep = new Set(activeCwds);
  claudeCache.forEach((_cache, cwd) => {
    if (!keep.has(cwd)) {
      claudeCache.delete(cwd);
    }
  });
}

module.exports = {
  getLatestClaudeSessionForCwd,
  pruneClaudeCaches
};
