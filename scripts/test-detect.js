'use strict';

// Test: (1) incremental wire parsing produces the same result as a full parse,
// (2) the waiting heuristic, (3) the perf win of cached polling.

const fs = require('fs');
const os = require('os');
const path = require('path');

function freshKimi() {
  Object.keys(require.cache)
    .filter((key) => key.includes('/src/detect/'))
    .forEach((key) => delete require.cache[key]);
  return require('../src/detect/kimi');
}

function makeSessionDir(root) {
  const dir = path.join(root, 'agents', 'main');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'wire.jsonl');
}

const now = Date.now();
const events = [
  { type: 'turn.prompt', input: [{ type: 'text', text: '帮我重构一下检测模块' }], time: now - 60000 },
  { type: 'context.append_loop_event', event: { type: 'step.begin' }, time: now - 59000 },
  { type: 'context.append_loop_event', event: { type: 'tool.call' }, time: now - 58000 },
  { type: 'context.append_loop_event', event: { type: 'tool.result' }, time: now - 57000 },
  { type: 'context.append_loop_event', event: { type: 'step.end', finishReason: 'tool_use' }, time: now - 56000 },
  { type: 'context.append_loop_event', event: { type: 'step.begin' }, time: now - 55000 }
];
const lines = events.map((event) => JSON.stringify(event) + '\n');

let pass = 0;
let fail = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) { pass += 1; } else {
    fail += 1;
    console.log(`FAIL ${name}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-test-'));

// --- 1. incremental vs full parse (append line by line, split mid-line too) ---
{
  const sessionDir = path.join(tmp, 's1');
  const wirePath = makeSessionDir(sessionDir);
  const kimiInc = freshKimi();
  fs.writeFileSync(wirePath, '');

  let incResult;
  lines.forEach((line) => {
    // Append in two halves to exercise the partial-line remainder path.
    const half = Math.floor(Buffer.byteLength(line) / 2);
    const buf = Buffer.from(line);
    fs.appendFileSync(wirePath, buf.subarray(0, half));
    kimiInc.getKimiWireState(sessionDir);
    fs.appendFileSync(wirePath, buf.subarray(half));
    incResult = kimiInc.getKimiWireState(sessionDir);
  });

  const kimiFull = freshKimi();
  const fullResult = kimiFull.getKimiWireState(sessionDir);
  check('incremental == full', incResult, fullResult);
  check('mid-turn isWorking', incResult.isWorking, true);
  check('title from latest prompt', incResult.title, '重构一下检测模块');
}

// --- 2. waiting heuristic ---
{
  // Stalled at step.begin, non-auto mode, old mtime -> waiting.
  const sessionDir = path.join(tmp, 's2');
  const wirePath = makeSessionDir(sessionDir);
  fs.writeFileSync(wirePath, lines.join(''));
  const past = new Date(Date.now() - 60000);
  fs.utimesSync(wirePath, past, past);
  const kimi = freshKimi();
  check('stalled mid-step => waiting', kimi.getKimiWireState(sessionDir).isWaiting, true);

  // Fresh mtime -> not waiting (still streaming).
  fs.utimesSync(wirePath, new Date(), new Date());
  const kimi2 = freshKimi();
  check('fresh mtime => not waiting', kimi2.getKimiWireState(sessionDir).isWaiting, false);

  // yolo mode -> not waiting even when stalled.
  const sessionDir3 = path.join(tmp, 's3');
  const wirePath3 = makeSessionDir(sessionDir3);
  fs.writeFileSync(wirePath3, JSON.stringify({ type: 'permission.set_mode', mode: 'yolo' }) + '\n' + lines.join(''));
  fs.utimesSync(wirePath3, past, past);
  const kimi3 = freshKimi();
  check('yolo mode => not waiting', kimi3.getKimiWireState(sessionDir3).isWaiting, false);

  // Stalled at tool.call tail (long tool run) -> not waiting.
  const sessionDir4 = path.join(tmp, 's4');
  const wirePath4 = makeSessionDir(sessionDir4);
  fs.writeFileSync(wirePath4, lines.slice(0, 3).join(''));
  fs.utimesSync(wirePath4, past, past);
  const kimi4 = freshKimi();
  const s4 = kimi4.getKimiWireState(sessionDir4);
  check('tool.call tail => working, not waiting', [s4.isWorking, s4.isWaiting], [true, false]);

  // Turn ended -> idle.
  const sessionDir5 = path.join(tmp, 's5');
  const wirePath5 = makeSessionDir(sessionDir5);
  fs.writeFileSync(wirePath5, lines.join('') + JSON.stringify({
    type: 'context.append_loop_event',
    event: { type: 'step.end', finishReason: 'end_turn' },
    time: now - 1000
  }) + '\n');
  const kimi5 = freshKimi();
  check('end_turn => idle', kimi5.getKimiWireState(sessionDir5).isWorking, false);

  // turn.cancel -> idle.
  const sessionDir6 = path.join(tmp, 's6');
  const wirePath6 = makeSessionDir(sessionDir6);
  fs.writeFileSync(wirePath6, lines.join('') + JSON.stringify({ type: 'turn.cancel', time: now - 1000 }) + '\n');
  const kimi6 = freshKimi();
  check('turn.cancel => idle', kimi6.getKimiWireState(sessionDir6).isWorking, false);

  // Pending AskUserQuestion -> waiting immediately (no stall, mode-independent).
  const askLine = JSON.stringify({
    type: 'context.append_loop_event',
    event: { type: 'tool.call', name: 'AskUserQuestion' },
    time: now - 2000
  }) + '\n';
  const sessionDir8 = path.join(tmp, 's8');
  const wirePath8 = makeSessionDir(sessionDir8);
  fs.writeFileSync(wirePath8, JSON.stringify({ type: 'permission.set_mode', mode: 'yolo' }) + '\n' + lines.join('') + askLine);
  const kimi8 = freshKimi();
  const s8 = kimi8.getKimiWireState(sessionDir8);
  check('pending AskUserQuestion => waiting', [s8.isWorking, s8.isWaiting], [true, true]);

  // Question answered (tool.result follows) -> back to working, not waiting.
  const sessionDir9 = path.join(tmp, 's9');
  const wirePath9 = makeSessionDir(sessionDir9);
  fs.writeFileSync(wirePath9, lines.join('') + askLine + JSON.stringify({
    type: 'context.append_loop_event',
    event: { type: 'tool.result' },
    time: now - 1000
  }) + '\n');
  const kimi9 = freshKimi();
  const s9 = kimi9.getKimiWireState(sessionDir9);
  check('answered question => not waiting', [s9.isWorking, s9.isWaiting], [true, false]);
}

// --- 3. perf: cached repolls should not re-read the file ---
{
  const sessionDir = path.join(tmp, 's7');
  const wirePath = makeSessionDir(sessionDir);
  const bigLine = JSON.stringify({
    type: 'context.append_loop_event',
    event: { type: 'content.part', text: 'x'.repeat(400) },
    time: now
  }) + '\n';
  fs.writeFileSync(wirePath, lines.join('') + bigLine.repeat(50000)); // ~25MB

  const kimi = freshKimi();
  const t1 = process.hrtime.bigint();
  kimi.getKimiWireState(sessionDir);
  const firstMs = Number(process.hrtime.bigint() - t1) / 1e6;

  const t2 = process.hrtime.bigint();
  for (let i = 0; i < 100; i += 1) {
    kimi.getKimiWireState(sessionDir);
  }
  const repollMs = Number(process.hrtime.bigint() - t2) / 1e6 / 100;

  const sizeMB = (fs.statSync(wirePath).size / 1024 / 1024).toFixed(1);
  console.log(`perf: wire ${sizeMB}MB, first(full) parse ${firstMs.toFixed(1)}ms, cached repoll ${repollMs.toFixed(3)}ms/call`);
  check('cached repoll < 1ms', repollMs < 1, true);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
