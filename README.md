# Agent Watch Pet

一个蓝色小圆球桌宠（参考 Kimi 吉祥物形象），会对本地 coding agent 的任务活动做出反应。基于 `agent-desktop-pet` 的检测能力重构。

## 状态

| 状态 | 触发条件 | 表现 |
|---|---|---|
| rest | 无任务 | 半透明、缓慢呼吸、闭眼、头顶 zzz |
| working | 1 个任务 | 弹跳（挤压拉伸）、蓝色光晕、角标显示 1 |
| swarm | 多个任务 | 更快弹跳、更亮光晕、环绕小圆点、角标显示 N |
| waiting | agent 等待权限确认 | 橙色光晕、左右摇摆、闪烁 "!" 角标 + 系统通知 |
| done | 某个 agent 任务全部完成 | 开心跳跃约 12 秒、绿色 "Done" 角标 + 系统通知（每个 agent 独立触发） |

waiting 判定（仅 Kimi Code）分两种：① 尾事件是 `AskUserQuestion`/`ExitPlanMode` 等交互工具的 `tool.call`——agent 正在向你提问，立即触发；② 审批启发式：回合进行中、尾事件停在 `step.begin`/`content.part`、wire 文件停更超过 15 秒、且权限模式不是 yolo/auto。后者在模型长时间思考时可能短暂误报。

## 表情包

每次启动随机选一套表情（`src/main/windows.js` 的 `EXPRESSION_PACKS`）：

- **classic**：圆润白眼 + 柔光高光（默认风格）
- **pixel**：像素风——方形眼睛/嘴、硬边界明暗色带、等宽字体角标、`steps()` 逐帧跳变动画

新增表情包：在 `pet.css` 里加一段 `body.pack-<name>` 覆盖样式，并把名字加进 `EXPRESSION_PACKS` 和 `pet.js` 的 `KNOWN_PACKS`。预览：`./node_modules/.bin/electron scripts/capture-states.js --pack=<name>`。

点击小球的脸部可打开/关闭任务详情面板；拖拽小球边缘可移动位置；托盘菜单可显示/隐藏、打开面板、退出。

## 支持的 agent

每 3 秒轮询以下数据源（macOS）：

- **进程扫描**：`ps` + `lsof` 识别 `kimi` / `codex` / `claude` / `opencode` / `cursor-agent` / `gemini` / `aider` / `amp` CLI 进程，CPU ≥ 1% 或 R 态视为在工作。名单在 `src/detect/processes.js` 的 `AGENT_DEFS` 中配置。进程 cwd 有 5 分钟缓存，避免每次轮询都跑 `lsof`。
- **Kimi Code 会话**：解析 `~/.kimi-code/sessions/` 下最新会话的 `state.json` 和 `wire.jsonl`，精确判断工作/等待确认状态并提取最新任务摘要。wire.jsonl 为**增量解析**（只读新追加的字节），长会话轮询开销接近零；会话目录扫描 30 秒刷新一次。
- **Claude Code 会话**：从 `~/.claude/projects/<munged-cwd>/*.jsonl` 尾部提取最新用户输入作为任务标题（工作状态仍用 CPU 启发式判定）。
- **Codex**：只读 `~/.codex/state_5.sqlite`，取 180 秒内活跃线程的标题。
- **外部状态文件**：`~/.coding-agent-pet/agents.json`，任何工具都可以主动上报，格式：

```json
{
  "agents": [
    {
      "id": "my-agent",
      "name": "My Agent",
      "status": "working",
      "taskCount": 2,
      "updatedAt": 1751791200000,
      "tasks": [{ "id": "t1", "title": "任务标题", "detail": "说明" }]
    }
  ]
}
```

`status` 为 `working` / `active` / `busy` / `running` 时计为工作中；`updatedAt` 超过 180 秒视为过期。

## 使用

```bash
npm install
npm start
```

模拟状态切换（无需真实 agent）：

```bash
node scripts/simulate.js 1   # working
node scripts/simulate.js 3   # swarm
node scripts/simulate.js 0   # 清空 -> done 动画 -> rest
```

检测层单元测试（增量解析、waiting 启发式、性能）：

```bash
npm test
```

## 结构

```
src/
├── main/          # Electron 主进程：窗口、托盘、3s 轮询推送
├── detect/        # agent 检测层（纯 Node，不依赖 Electron）
├── preload.js     # contextBridge：onAgentState / togglePanel / hidePanel / quit
└── renderer/      # pet（小球）与 panel（任务面板）
```
