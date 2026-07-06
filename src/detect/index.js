'use strict';

const {
  getCodingAgentProcesses,
  getProcessActivityState,
  getProcessTask,
  getAgentDisplayName
} = require('./processes');
const { pruneKimiCaches } = require('./kimi');
const { pruneClaudeCaches } = require('./claude');
const { getCodexRecentTasks, CODEX_ACTIVITY_WINDOW_SECONDS } = require('./codex');
const { readExternalAgentState, getAgentStateFilePath } = require('./external');
const { debugLog } = require('./text');

const AGENT_COMPLETION_VISIBLE_MS = 12000;

let previousAgentStatus = null;
let lastAgentCompletion = null;
let previousAgentCounts = new Map();
let previousAgentNames = new Map();
let recentCompletions = [];

function mergeAgentRecord(agentMap, record) {
  if (!record?.key) {
    return;
  }

  const existing = agentMap.get(record.key) || {
    key: record.key,
    name: record.name || getAgentDisplayName(record.key),
    activeTasks: 0,
    waitingTasks: 0,
    pids: [],
    tasks: [],
    idleTasks: [],
    sources: []
  };

  existing.name = record.name || existing.name;
  const nextActiveTasks = Number(record.activeTasks || 0);
  if (nextActiveTasks >= existing.activeTasks) {
    existing.activeTasks = nextActiveTasks;
    if (Array.isArray(record.tasks) && record.tasks.length > 0) {
      existing.tasks = record.tasks;
    }
  }
  existing.waitingTasks = Math.max(existing.waitingTasks, Number(record.waitingTasks || 0));
  existing.pids = Array.from(new Set([
    ...existing.pids,
    ...(record.pids || [])
  ]));
  existing.sources = Array.from(new Set([
    ...existing.sources,
    ...(record.sources || [])
  ]));
  if (existing.tasks.length === 0 && Array.isArray(record.tasks)) {
    existing.tasks = record.tasks;
  }
  if (Array.isArray(record.idleTasks) && record.idleTasks.length > 0) {
    existing.idleTasks = [
      ...existing.idleTasks,
      ...record.idleTasks
    ];
  }

  agentMap.set(existing.key, existing);
}

async function sampleAgentStatus() {
  const sampledAt = Date.now();
  const agentMap = new Map();

  const processAgents = await getCodingAgentProcesses();
  const processesByAgent = new Map();

  processAgents.forEach((agentProcess) => {
    const list = processesByAgent.get(agentProcess.agentKey) || [];
    list.push(agentProcess);
    processesByAgent.set(agentProcess.agentKey, list);
  });

  processesByAgent.forEach((processes, agentKey) => {
    const processesWithActivity = processes.map((agentProcess) => {
      const activityState = getProcessActivityState(agentProcess);
      return {
        ...agentProcess,
        activityReason: activityState.reason,
        isWorking: activityState.isWorking,
        isWaiting: activityState.isWaiting,
        session: activityState.session
      };
    });
    const workingProcesses = processesWithActivity.filter((agentProcess) => agentProcess.isWorking);
    const idleProcesses = processesWithActivity.filter((agentProcess) => !agentProcess.isWorking);

    mergeAgentRecord(agentMap, {
      key: agentKey,
      name: getAgentDisplayName(agentKey),
      activeTasks: workingProcesses.length,
      waitingTasks: workingProcesses.filter((agentProcess) => agentProcess.isWaiting).length,
      pids: processes.map((agentProcess) => agentProcess.pid),
      tasks: workingProcesses.map((agentProcess) => getProcessTask(agentProcess, 'working')),
      idleTasks: idleProcesses.map((agentProcess) => getProcessTask(agentProcess, 'idle')),
      sources: ['process']
    });
  });

  // Drop session caches belonging to processes that no longer exist.
  const activeCwds = processAgents.map((agentProcess) => agentProcess.cwd).filter(Boolean);
  pruneKimiCaches(activeCwds);
  pruneClaudeCaches(activeCwds);

  const codexRecentTasks = getCodexRecentTasks(sampledAt);
  const codexRecord = agentMap.get('codex');
  if (codexRecord && codexRecord.activeTasks > 0 && codexRecentTasks.length > 0) {
    codexRecord.tasks = codexRecentTasks.slice(0, codexRecord.activeTasks);
    codexRecord.sources = Array.from(new Set([
      ...codexRecord.sources,
      'codex-state'
    ]));
    agentMap.set('codex', codexRecord);
  }

  readExternalAgentState(sampledAt).forEach((record) => {
    mergeAgentRecord(agentMap, record);
  });

  const agents = Array.from(agentMap.values())
    .map((agent) => ({
      ...agent,
      activeTasks: Math.max(0, Math.round(agent.activeTasks)),
      waitingTasks: Math.max(0, Math.round(agent.waitingTasks || 0)),
      tasks: Array.isArray(agent.tasks) && agent.tasks.length > 0
        ? agent.tasks.slice(0, Math.max(0, Math.round(agent.activeTasks)))
        : [],
      idleTasks: Array.isArray(agent.idleTasks) ? agent.idleTasks : []
    }))
    .filter((agent) => agent.activeTasks > 0 || agent.idleTasks.length > 0)
    .sort((left, right) => left.name.localeCompare(right.name));
  const taskCount = agents.reduce((sum, agent) => sum + agent.activeTasks, 0);
  const waitingCount = agents.reduce((sum, agent) => sum + agent.waitingTasks, 0);
  const previousTaskCount = Number(previousAgentStatus?.taskCount || 0);

  // Per-agent completion: an agent whose active tasks dropped to zero has
  // finished its work, even if other agents are still running.
  const currentCounts = new Map(agents.map((agent) => [agent.key, agent.activeTasks]));
  previousAgentCounts.forEach((previousActive, key) => {
    const currentActive = currentCounts.get(key) || 0;
    if (previousActive > 0 && currentActive === 0) {
      recentCompletions.push({
        key,
        name: previousAgentNames.get(key) || key,
        completedAt: sampledAt,
        previousActiveTasks: previousActive
      });
    }
  });
  previousAgentCounts = currentCounts;
  previousAgentNames = new Map(agents.map((agent) => [agent.key, agent.name]));
  recentCompletions = recentCompletions
    .filter((completion) => sampledAt - completion.completedAt <= AGENT_COMPLETION_VISIBLE_MS);

  if (previousAgentStatus && previousTaskCount > 0 && taskCount === 0) {
    lastAgentCompletion = {
      completedAt: sampledAt,
      previousTaskCount,
      previousAgents: previousAgentStatus.agents || []
    };
  }

  const recentCompletion = lastAgentCompletion
    && sampledAt - lastAgentCompletion.completedAt <= AGENT_COMPLETION_VISIBLE_MS
      ? lastAgentCompletion
      : null;

  const status = {
    available: true,
    taskCount,
    waitingCount,
    agentCount: agents.length,
    agents,
    sampledAt,
    activityWindowSeconds: CODEX_ACTIVITY_WINDOW_SECONDS,
    stateFilePath: getAgentStateFilePath(),
    completion: recentCompletion,
    completions: recentCompletions.slice()
  };

  debugLog('agent-status', JSON.stringify({
    taskCount: status.taskCount,
    waitingCount: status.waitingCount,
    agents: status.agents.map((agent) => ({
      name: agent.name,
      activeTasks: agent.activeTasks,
      waitingTasks: agent.waitingTasks,
      sources: agent.sources
    }))
  }));

  previousAgentStatus = status;
  return status;
}

module.exports = {
  sampleAgentStatus,
  AGENT_COMPLETION_VISIBLE_MS
};
