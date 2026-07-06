#!/usr/bin/env node
'use strict';

// Simulate agent activity by writing ~/.coding-agent-pet/agents.json.
// Usage:
//   node scripts/simulate.js 1     -> 1 working task  (pet: working)
//   node scripts/simulate.js 3     -> 3 working tasks (pet: swarm)
//   node scripts/simulate.js 0     -> clear           (pet: done -> rest)

const fs = require('fs');
const os = require('os');
const path = require('path');

const stateDir = path.join(os.homedir(), '.coding-agent-pet');
const stateFile = path.join(stateDir, 'agents.json');

const count = Math.max(0, Number(process.argv[2] ?? 1) || 0);
const now = Date.now();

const agents = count === 0
  ? []
  : [{
    id: 'simulated-agent',
    name: 'Simulated Agent',
    status: 'working',
    taskCount: count,
    updatedAt: now,
    tasks: Array.from({ length: count }, (_, index) => ({
      id: `sim-${index + 1}`,
      title: `模拟任务 #${index + 1}`,
      detail: `由 scripts/simulate.js 写入 · ${new Date(now).toLocaleTimeString()}`,
      updatedAt: now
    }))
  }];

fs.mkdirSync(stateDir, { recursive: true });
fs.writeFileSync(stateFile, JSON.stringify({ agents }, null, 2));

console.log(`Wrote ${stateFile} with ${count} working task(s).`);
