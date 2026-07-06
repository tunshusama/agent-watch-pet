'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { summarizeTaskText, getTextFromKimiContent, stripSystemBlocks, debugLog } = require('./text');

// A turn that is mid-step but whose wire file stopped growing for this long is
// most likely blocked on a permission prompt (the wire has no explicit
// "approval pending" event; approvals are only recorded after the user answers).
const WAITING_STALL_MS = 15000;
// Re-scan the sessions root for new workspace/session dirs at most this often.
const SESSION_RESCAN_MS = 30000;

const TRIVIAL_MESSAGE_PATTERN = /^(现在什么进度了|进度|继续|你好|好的|ok|okay|yes|hi|hello|continue)$/i;

// Tools that block on user input: a pending call to one of these means the
// agent is waiting for the user right now (e.g. plan-mode questions).
const INTERACTIVE_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);

// wirePath -> incremental parse cache
const wireCache = new Map();
// cwd -> session lookup cache
const sessionCache = new Map();

function createWireParseState() {
  return {
    latestSubstantiveMessage: '',
    latestUserPromptAt: 0,
    latestEndTurnAt: 0,
    latestToolUseAt: 0,
    lastEventType: '',
    lastToolCallName: '',
    permissionMode: ''
  };
}

function applyWireLine(state, line) {
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    return; // Ignore malformed or partial event lines.
  }

  if (event.type === 'turn.prompt') {
    const text = stripSystemBlocks(getTextFromKimiContent(event.input));
    if (text.length > 4 && !TRIVIAL_MESSAGE_PATTERN.test(text)) {
      state.latestSubstantiveMessage = text;
    }
    state.latestUserPromptAt = Number(event.time || Date.now());
    state.lastEventType = 'turn.prompt';
    return;
  }

  if (event.type === 'context.append_message' && event.message?.role === 'user') {
    const text = stripSystemBlocks(getTextFromKimiContent(event.message.content));
    if (text.length > 4 && !TRIVIAL_MESSAGE_PATTERN.test(text)) {
      state.latestSubstantiveMessage = text;
    }
    state.latestUserPromptAt = Number(event.time || state.latestUserPromptAt || Date.now());
    return;
  }

  if (event.type === 'turn.cancel') {
    // A cancelled turn is over even though no end_turn step was recorded.
    state.latestEndTurnAt = Number(event.time || Date.now());
    state.lastEventType = 'turn.cancel';
    return;
  }

  if (event.type === 'permission.set_mode') {
    state.permissionMode = String(event.mode || event.permissionMode || event.value || '');
    return;
  }

  if (event.type === 'permission.record_approval_result') {
    state.lastEventType = 'approval.result';
    return;
  }

  if (event.type === 'context.append_loop_event') {
    const loopEvent = event.event || {};
    if (loopEvent.type) {
      state.lastEventType = loopEvent.type;
    }
    if (loopEvent.type === 'tool.call') {
      state.lastToolCallName = String(loopEvent.name || '');
    }
    if (loopEvent.type === 'step.end' && loopEvent.finishReason === 'end_turn') {
      state.latestEndTurnAt = Number(event.time || state.latestEndTurnAt || Date.now());
    } else if (loopEvent.finishReason === 'tool_use' || loopEvent.type === 'tool.start' || loopEvent.type === 'tool.call') {
      state.latestToolUseAt = Number(event.time || state.latestToolUseAt || Date.now());
    }
  }
}

// Incrementally parse a wire.jsonl: only bytes appended since the previous call
// are read, so long-running sessions stay cheap to poll.
function getKimiWireState(sessionDir) {
  const wirePath = path.join(sessionDir, 'agents', 'main', 'wire.jsonl');
  let stat;

  try {
    stat = fs.statSync(wirePath);
  } catch {
    wireCache.delete(wirePath);
    return { title: '', isWorking: false, isWaiting: false };
  }

  let cache = wireCache.get(wirePath);

  if (!cache || stat.size < cache.offset) {
    cache = {
      offset: 0,
      remainder: Buffer.alloc(0),
      state: createWireParseState()
    };
  }

  if (stat.size > cache.offset) {
    try {
      const fd = fs.openSync(wirePath, 'r');
      let appended;
      try {
        const length = stat.size - cache.offset;
        appended = Buffer.alloc(length);
        fs.readSync(fd, appended, 0, length, cache.offset);
      } finally {
        fs.closeSync(fd);
      }

      const data = Buffer.concat([cache.remainder, appended]);
      const lastNewline = data.lastIndexOf(0x0a);

      if (lastNewline === -1) {
        cache.remainder = data;
      } else {
        data.subarray(0, lastNewline)
          .toString('utf8')
          .split('\n')
          .filter(Boolean)
          .forEach((line) => applyWireLine(cache.state, line));
        cache.remainder = Buffer.from(data.subarray(lastNewline + 1));
      }

      cache.offset = stat.size;
      wireCache.set(wirePath, cache);
    } catch (error) {
      debugLog('failed-to-read-kimi-wire', { sessionDir, error: error?.message || String(error) });
      wireCache.delete(wirePath);
      return { title: '', isWorking: false, isWaiting: false };
    }
  }

  const state = cache.state;
  const isWorking = state.latestUserPromptAt > 0
    && state.latestEndTurnAt < state.latestUserPromptAt
    && state.latestToolUseAt >= state.latestUserPromptAt;

  // Waiting heuristic: turn in progress, plus one of two signals below.
  // Two ways to be waiting on the user:
  // 1. The tail event is a call to an interactive tool (a question or a plan
  //    approval) — that tool blocks on user input by definition, no stall or
  //    permission-mode check needed.
  // 2. Approval heuristic: tail event is mid-step output (not a running tool
  //    call), auto-approving modes ruled out, and the wire has stalled. A
  //    stalled ordinary tool.call tail means a long tool run, not approval.
  const isInteractiveToolPending = state.lastEventType === 'tool.call'
    && INTERACTIVE_TOOLS.has(state.lastToolCallName);
  const isApprovalStall = ['step.begin', 'content.part'].includes(state.lastEventType)
    && !/^(yolo|auto)$/i.test(state.permissionMode)
    && Date.now() - stat.mtimeMs > WAITING_STALL_MS;
  const isWaiting = isWorking && (isInteractiveToolPending || isApprovalStall);

  return {
    title: summarizeTaskText(state.latestSubstantiveMessage),
    isWorking,
    isWaiting
  };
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

// Scan the sessions root for the newest session dir belonging to this cwd.
function resolveLatestSessionDir(cwd) {
  const sessionsRoot = path.join(os.homedir(), '.kimi-code', 'sessions');

  if (!fs.existsSync(sessionsRoot)) {
    return null;
  }

  // Workspace dirs are named wd_<slug>_<sha256(cwd)[:12]>. Match by the exact
  // hash suffix first; fall back to the slug prefix for older layouts.
  const workspaceHash = getWorkspaceHash(cwd);
  const projectSlug = getSafeProjectSlug(cwd);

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
        let stat;

        try {
          stat = fs.statSync(statePath);
        } catch {
          return;
        }

        if (!latestSession || stat.mtimeMs > latestSession.mtimeMs) {
          latestSession = { sessionDir, statePath, mtimeMs: stat.mtimeMs };
        }
      });
  });

  return latestSession;
}

function getLatestKimiCodeSessionForCwd(cwd) {
  if (!cwd) {
    return null;
  }

  try {
    const now = Date.now();
    let cache = sessionCache.get(cwd);

    // The directory scan is the expensive part; refresh it on an interval.
    // state.json itself is stat'ed on every poll, which is cheap.
    if (!cache || now - cache.resolvedAt > SESSION_RESCAN_MS) {
      const latestSession = resolveLatestSessionDir(cwd);
      cache = { resolvedAt: now, latestSession, stateMtimeMs: 0, stateData: null };
      sessionCache.set(cwd, cache);
    }

    if (!cache.latestSession) {
      return null;
    }

    const { sessionDir, statePath } = cache.latestSession;
    const stateStat = fs.statSync(statePath);

    if (!cache.stateData || stateStat.mtimeMs !== cache.stateMtimeMs) {
      const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      cache.stateData = {
        rawTitle: String(state.title || '').trim(),
        rawPrompt: stripSystemBlocks(String(state.lastPrompt || '')),
        updatedAt: Number.isFinite(Date.parse(state.updatedAt))
          ? Date.parse(state.updatedAt)
          : stateStat.mtimeMs
      };
      cache.stateMtimeMs = stateStat.mtimeMs;
    }

    const { rawTitle, rawPrompt, updatedAt } = cache.stateData;
    const wireState = getKimiWireState(sessionDir);
    // Prefer a concise summary of the user's latest input (state.lastPrompt),
    // then the latest wire message, then the session title. Very short prompts
    // ("继续", "到哪里") carry no task info, so fall through to richer sources.
    const promptSummary = summarizeTaskText(rawPrompt);
    const title = (promptSummary.length >= 5 ? promptSummary : '')
      || wireState.title
      || (rawTitle !== 'New Session' ? rawTitle : '')
      || promptSummary
      || `Kimi Code in ${path.basename(cwd)}`;

    return {
      title: title.replace(/\s+/g, ' '),
      detail: cwd,
      updatedAt,
      sessionDir,
      isWorking: wireState.isWorking,
      isWaiting: wireState.isWaiting
    };
  } catch (error) {
    debugLog('failed-to-read-kimi-session', { cwd, error: error?.message || String(error) });
    sessionCache.delete(cwd);
    return null;
  }
}

// Drop caches for paths that no longer have a live agent process, so a
// long-running pet does not accumulate stale entries.
function pruneKimiCaches(activeCwds) {
  const keepCwds = new Set(activeCwds);
  const keepSessionDirs = new Set();

  sessionCache.forEach((cache, cwd) => {
    if (!keepCwds.has(cwd)) {
      sessionCache.delete(cwd);
      return;
    }
    if (cache.latestSession) {
      keepSessionDirs.add(cache.latestSession.sessionDir);
    }
  });

  wireCache.forEach((_cache, wirePath) => {
    const sessionDir = path.dirname(path.dirname(path.dirname(wirePath)));
    if (!keepSessionDirs.has(sessionDir)) {
      wireCache.delete(wirePath);
    }
  });
}

module.exports = {
  getKimiWireState,
  getLatestKimiCodeSessionForCwd,
  pruneKimiCaches
};
