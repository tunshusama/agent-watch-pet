'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { summarizeTaskText, getTextFromKimiContent, debugLog } = require('./text');

function getKimiWireState(sessionDir) {
  const wirePath = path.join(sessionDir, 'agents', 'main', 'wire.jsonl');

  if (!fs.existsSync(wirePath)) {
    return {
      title: '',
      isWorking: false
    };
  }

  try {
    const lines = fs.readFileSync(wirePath, 'utf8')
      .split('\n')
      .filter(Boolean);
    const userMessages = [];
    let latestUserPromptAt = 0;
    let latestEndTurnAt = 0;
    let latestToolUseAt = 0;

    lines.forEach((line) => {
      try {
        const event = JSON.parse(line);

        if (event.type === 'turn.prompt') {
          userMessages.push(getTextFromKimiContent(event.input));
          latestUserPromptAt = Number(event.time || Date.now());
          return;
        }

        if (event.type === 'context.append_message' && event.message?.role === 'user') {
          userMessages.push(getTextFromKimiContent(event.message.content));
          latestUserPromptAt = Number(event.time || latestUserPromptAt || Date.now());
          return;
        }

        if (event.type === 'context.append_loop_event') {
          const loopEvent = event.event || {};
          if (loopEvent.type === 'step.end' && loopEvent.finishReason === 'end_turn') {
            latestEndTurnAt = Number(event.time || latestEndTurnAt || Date.now());
          } else if (loopEvent.finishReason === 'tool_use' || loopEvent.type === 'tool.start') {
            latestToolUseAt = Number(event.time || latestToolUseAt || Date.now());
          }
        }
      } catch {
        // Ignore malformed or partial event lines.
      }
    });

    const firstSubstantiveMessage = userMessages
      .map((message) => message.trim())
      .find((message) => message.length > 4 && !/^(现在什么进度了|进度|你好|hi|hello)$/i.test(message));

    return {
      title: summarizeTaskText(firstSubstantiveMessage),
      isWorking: latestUserPromptAt > 0
        && latestEndTurnAt < latestUserPromptAt
        && latestToolUseAt >= latestUserPromptAt
    };
  } catch (error) {
    debugLog('failed-to-read-kimi-wire', { sessionDir, error: error?.message || String(error) });
    return {
      title: '',
      isWorking: false
    };
  }
}

function getSafeProjectSlug(cwd) {
  const baseName = path.basename(String(cwd || '').replace(/\/$/, ''));
  return baseName
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function getWorkspaceHash(cwd) {
  return crypto.createHash('sha256')
    .update(String(cwd || ''))
    .digest('hex')
    .slice(0, 12);
}

function getLatestKimiCodeSessionForCwd(cwd) {
  if (!cwd) {
    return null;
  }

  const sessionsRoot = path.join(os.homedir(), '.kimi-code', 'sessions');

  if (!fs.existsSync(sessionsRoot)) {
    return null;
  }

  // Workspace dirs are named wd_<slug>_<sha256(cwd)[:12]>. Match by the exact
  // hash suffix first; fall back to the slug prefix for older layouts.
  const workspaceHash = getWorkspaceHash(cwd);
  const projectSlug = getSafeProjectSlug(cwd);

  try {
    const allWorkspaceDirs = fs.readdirSync(sessionsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith('wd_'));
    let workspaceDirs = allWorkspaceDirs
      .filter((entry) => entry.name.endsWith(`_${workspaceHash}`))
      .map((entry) => path.join(sessionsRoot, entry.name));

    if (workspaceDirs.length === 0 && projectSlug) {
      workspaceDirs = allWorkspaceDirs
        .filter((entry) => entry.name.startsWith(`wd_${projectSlug}_`))
        .map((entry) => path.join(sessionsRoot, entry.name));
    }
    let latestSession = null;

    workspaceDirs.forEach((workspaceDir) => {
      fs.readdirSync(workspaceDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .forEach((entry) => {
          const sessionDir = path.join(workspaceDir, entry.name);
          const statePath = path.join(sessionDir, 'state.json');

          if (!fs.existsSync(statePath)) {
            return;
          }

          const stat = fs.statSync(statePath);
          if (!latestSession || stat.mtimeMs > latestSession.mtimeMs) {
            latestSession = {
              sessionDir,
              statePath,
              mtimeMs: stat.mtimeMs
            };
          }
        });
    });

    if (!latestSession) {
      return null;
    }

    const state = JSON.parse(fs.readFileSync(latestSession.statePath, 'utf8'));
    const rawTitle = String(state.title || '').trim();
    const rawPrompt = String(state.lastPrompt || '').trim();
    const wireState = getKimiWireState(latestSession.sessionDir);
    const title = rawTitle && rawTitle !== 'New Session'
      ? rawTitle
      : wireState.title || summarizeTaskText(rawPrompt) || `Kimi Code in ${path.basename(cwd)}`;

    return {
      title: title.replace(/\s+/g, ' '),
      detail: cwd,
      updatedAt: Number.isFinite(Date.parse(state.updatedAt))
        ? Date.parse(state.updatedAt)
        : latestSession.mtimeMs,
      sessionDir: latestSession.sessionDir,
      isWorking: wireState.isWorking
    };
  } catch (error) {
    debugLog('failed-to-read-kimi-session', { cwd, error: error?.message || String(error) });
    return null;
  }
}

module.exports = {
  getKimiWireState,
  getLatestKimiCodeSessionForCwd
};
