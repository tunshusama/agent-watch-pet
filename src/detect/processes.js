'use strict';

const path = require('path');
const util = require('util');
const { execFile } = require('child_process');

const { getLatestKimiCodeSessionForCwd } = require('./kimi');
const { summarizeCommand } = require('./text');

const execFileAsync = util.promisify(execFile);

const PROCESS_ACTIVE_CPU_THRESHOLD = 1;

// Recognized local coding agent CLIs. Add entries here to track more agents.
const AGENT_DEFS = [
  {
    key: 'kimi-code',
    name: 'Kimi Code',
    executables: ['kimi'],
    excludes: ['/applications/kimi.app/', '.kimi-webbridge']
  },
  {
    key: 'codex',
    name: 'Codex',
    executables: ['codex'],
    excludes: ['/applications/codex.app/contents/resources/codex app-server']
  },
  { key: 'claude-code', name: 'Claude Code', executables: ['claude'] },
  { key: 'opencode', name: 'OpenCode', executables: ['opencode'] },
  { key: 'cursor-agent', name: 'Cursor Agent', executables: ['cursor-agent'], commandIncludes: ['cursor-agent'] },
  { key: 'gemini-cli', name: 'Gemini CLI', executables: ['gemini'] },
  { key: 'aider', name: 'Aider', executables: ['aider'] },
  { key: 'amp', name: 'Amp', executables: ['amp'] }
];

// Helper processes that must never be counted as agents, no matter the name.
const GLOBAL_EXCLUDES = [
  '/applications/codex.app/',
  '/.codex/computer-use/',
  'mcp-server-darwin-arm64 --app desktop --agent codexcli',
  '/cua_node/bin/node_repl'
];

function getProcessExecutableName(command) {
  const firstToken = String(command || '').trim().split(/\s+/)[0] || '';
  return path.basename(firstToken).replace(/\.exe$/i, '').toLowerCase();
}

function getAgentKeyFromProcess(command) {
  const normalizedCommand = String(command || '').toLowerCase();
  const executableName = getProcessExecutableName(command);

  if (GLOBAL_EXCLUDES.some((pattern) => normalizedCommand.includes(pattern))) {
    return null;
  }

  for (const def of AGENT_DEFS) {
    const matchesExecutable = def.executables.includes(executableName);
    const matchesCommand = (def.commandIncludes || [])
      .some((pattern) => normalizedCommand.includes(pattern));

    if (!matchesExecutable && !matchesCommand) {
      continue;
    }

    if ((def.excludes || []).some((pattern) => normalizedCommand.includes(pattern))) {
      continue;
    }

    return def.key;
  }

  return null;
}

function getAgentDisplayName(agentKey) {
  const def = AGENT_DEFS.find((entry) => entry.key === agentKey);
  return def ? def.name : agentKey;
}

async function getProcessWorkingDirectory(pid) {
  if (!Number.isFinite(pid) || process.platform !== 'darwin') {
    return '';
  }

  try {
    const { stdout } = await execFileAsync('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], {
      timeout: 1000,
      maxBuffer: 64 * 1024
    });
    const cwdLine = stdout.split('\n').find((line) => line.startsWith('n'));
    return cwdLine ? cwdLine.slice(1) : '';
  } catch {
    return '';
  }
}

async function getCodingAgentProcesses() {
  if (process.platform === 'win32') {
    return [];
  }

  try {
    const { stdout } = await execFileAsync('ps', ['-axo', 'pid=,ppid=,stat=,pcpu=,command='], {
      timeout: 3000,
      maxBuffer: 1024 * 1024
    });

    const processes = stdout
      .split('\n')
      .map((line) => {
        const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+(.+)$/);

        if (!match) {
          return null;
        }

        const [, pid, ppid, stat, pcpu, command] = match;
        const agentKey = getAgentKeyFromProcess(command);

        if (!agentKey) {
          return null;
        }

        return {
          pid: Number(pid),
          ppid: Number(ppid),
          stat,
          pcpu: Number(pcpu),
          command,
          agentKey
        };
      })
      .filter(Boolean);

    return Promise.all(processes.map(async (agentProcess) => ({
      ...agentProcess,
      cwd: await getProcessWorkingDirectory(agentProcess.pid)
    })));
  } catch (error) {
    console.error('Failed to inspect coding agent processes', error);
    return [];
  }
}

function isProcessCurrentlyActive(agentProcess) {
  const cpu = Number(agentProcess?.pcpu || 0);
  const stat = String(agentProcess?.stat || '');
  return cpu >= PROCESS_ACTIVE_CPU_THRESHOLD || stat.includes('R');
}

function getProcessActivityState(agentProcess) {
  const session = agentProcess.agentKey === 'kimi-code'
    ? getLatestKimiCodeSessionForCwd(agentProcess.cwd)
    : null;

  if (session) {
    return {
      isWorking: session.isWorking,
      reason: session.isWorking ? 'session running' : 'session complete',
      session
    };
  }

  const isCurrentlyActive = isProcessCurrentlyActive(agentProcess);

  if (isCurrentlyActive) {
    return {
      isWorking: true,
      reason: 'process active',
      session: null
    };
  }

  return {
    isWorking: false,
    reason: 'idle',
    session: null
  };
}

function getProcessTask(agentProcess, state = 'working') {
  const name = getAgentDisplayName(agentProcess.agentKey);
  const isIdle = state === 'idle';
  const session = agentProcess.session || (
    agentProcess.agentKey === 'kimi-code'
      ? getLatestKimiCodeSessionForCwd(agentProcess.cwd)
      : null
  );

  return {
    id: `${agentProcess.agentKey}-${agentProcess.pid}`,
    kind: session ? (isIdle ? 'idle session' : 'session') : (isIdle ? 'idle process' : 'process'),
    title: session?.title || `${name} CLI${isIdle ? ' idle' : ''}`,
    detail: [
      session?.detail || agentProcess.cwd,
      `pid ${agentProcess.pid}`,
      `cpu ${Number(agentProcess.pcpu || 0).toFixed(1)}%`,
      agentProcess.activityReason,
      summarizeCommand(agentProcess.command)
    ].filter(Boolean).join(' · '),
    updatedAt: session?.updatedAt || Date.now()
  };
}

module.exports = {
  AGENT_DEFS,
  getCodingAgentProcesses,
  getProcessActivityState,
  getProcessTask,
  getAgentDisplayName
};
