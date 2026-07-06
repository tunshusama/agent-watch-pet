# Agent Watch Pet

一个蓝色小圆球桌宠（参考 Kimi 吉祥物形象），会对本地 coding agent 的任务活动做出反应。基于 `agent-desktop-pet` 的检测能力重构。

## 状态

| 状态 | 触发条件 | 表现 |
|---|---|---|
| rest | 无任务 | 半透明、缓慢呼吸、闭眼、头顶 zzz |
| working | 1 个任务 | 弹跳（挤压拉伸）、蓝色光晕、角标显示 1 |
| swarm | 多个任务 | 更快弹跳、更亮光晕、环绕小圆点、角标显示 N |
| done | 任务全部完成 | 开心跳跃约 12 秒、绿色 "Done" 角标 + 系统通知 |

点击小球的脸部可打开/关闭任务详情面板；拖拽小球边缘可移动位置；托盘菜单可显示/隐藏、打开面板、退出。

## 支持的 agent

每 3 秒轮询以下数据源（macOS）：

- **进程扫描**：`ps` + `lsof` 识别 `kimi` / `codex` / `claude` / `opencode` / `cursor-agent` / `gemini` / `aider` / `amp` CLI 进程，CPU ≥ 1% 或 R 态视为在工作。名单在 `src/detect/processes.js` 的 `AGENT_DEFS` 中配置。
- **Kimi Code 会话**：解析 `~/.kimi-code/sessions/` 下最新会话的 `state.json` 和 `wire.jsonl`，精确判断是否在执行任务并提取任务标题。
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

## 结构

```
src/
├── main/          # Electron 主进程：窗口、托盘、3s 轮询推送
├── detect/        # agent 检测层（纯 Node，不依赖 Electron）
├── preload.js     # contextBridge：onAgentState / togglePanel / hidePanel / quit
└── renderer/      # pet（小球）与 panel（任务面板）
```
