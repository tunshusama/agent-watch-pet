'use strict';

const content = document.getElementById('content');
const summary = document.getElementById('summary');
const footer = document.getElementById('footer');

function createTaskCard(task) {
  const card = document.createElement('div');
  card.className = task.waiting ? 'task waiting' : 'task';

  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = task.title || '(untitled)';

  if (task.waiting) {
    const tag = document.createElement('span');
    tag.className = 'tag-waiting';
    tag.textContent = '等待确认';
    title.prepend(tag);
  }

  card.appendChild(title);

  if (task.detail) {
    const detail = document.createElement('div');
    detail.className = 'detail';
    detail.textContent = task.detail;
    card.appendChild(detail);
  }

  return card;
}

function render(status) {
  const agents = Array.isArray(status?.agents) ? status.agents : [];
  const taskCount = Number(status?.taskCount || 0);
  const waitingCount = Number(status?.waitingCount || 0);

  summary.textContent = waitingCount > 0
    ? `· ${waitingCount} 个等待确认`
    : (taskCount > 0 ? `· ${taskCount} 个任务进行中` : '· 空闲');

  content.replaceChildren();

  const workingAgents = agents.filter((agent) => agent.activeTasks > 0);
  const idleTasks = agents.flatMap((agent) => agent.idleTasks || []);

  if (workingAgents.length === 0 && idleTasks.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = '还没有检测到 agent 活动';
    content.appendChild(empty);
  }

  workingAgents.forEach((agent) => {
    const group = document.createElement('div');
    group.className = 'agent-group';

    const name = document.createElement('div');
    name.className = 'agent-name';
    name.textContent = agent.name;

    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = `${agent.activeTasks} working`;
    name.appendChild(count);
    group.appendChild(name);

    (agent.tasks || []).forEach((task) => {
      group.appendChild(createTaskCard(task));
    });

    content.appendChild(group);
  });

  if (idleTasks.length > 0) {
    const idleSection = document.createElement('div');
    idleSection.className = 'idle-section';

    const heading = document.createElement('h2');
    heading.textContent = '空闲 CLI（不计入任务数）';
    idleSection.appendChild(heading);

    idleTasks.forEach((task) => {
      idleSection.appendChild(createTaskCard(task));
    });

    content.appendChild(idleSection);
  }

  if (status?.sampledAt) {
    footer.textContent = `更新于 ${new Date(status.sampledAt).toLocaleTimeString()}`;
  }
}

document.getElementById('close').addEventListener('click', () => {
  window.petAPI.hidePanel();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    window.petAPI.hidePanel();
  }
});

window.petAPI.onAgentState(render);
