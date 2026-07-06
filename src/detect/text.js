'use strict';

function summarizeCommand(command) {
  const text = String(command || '').replace(/\s+/g, ' ').trim();
  if (text.length <= 120) {
    return text;
  }

  return `${text.slice(0, 117)}...`;
}

const SUMMARY_MAX_LENGTH = 48;

function summarizeTaskText(text) {
  const normalizedText = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalizedText) {
    return '';
  }

  const segments = normalizedText
    .split(/[。！？!?；;\n]/)
    .map((segment) => segment.trim())
    .filter(Boolean);
  const strongTaskSegments = segments
    .filter((segment) => /(帮我|你现在|请|please|can you|could you)/i.test(segment));
  const taskLikeSegments = segments
    .filter((segment) => /(帮我|你现在|请|写|生成|翻译|分析|看看|修复|优化|改|做|加|删|换|测试|部署|重构|create|write|generate|translate|analyze|fix|review|add|remove|update|refactor|implement|build|test)/i.test(segment));
  const selectedSegment = strongTaskSegments.at(-1) || taskLikeSegments.at(-1) || segments.at(-1) || normalizedText;

  // Strip polite fillers and leading list markers so only the task gist remains.
  const gist = selectedSegment
    .replace(/^[\d一二三四五六七八九十]+[.、，,)）:：]\s*/, '')
    .replace(/^(麻烦|请你|请|帮我|帮忙|你帮我|你|然后|接着|另外|还有|先|please|pls|can you|could you|now)\s*/i, '')
    .replace(/(吧|呢|哈|哦|啊|谢谢|thanks|thank you)[\s.!。！]*$/i, '')
    .replace(/[，,、．.:：;；\s]+$/, '')
    .trim() || selectedSegment;

  if (gist.length <= SUMMARY_MAX_LENGTH) {
    return gist;
  }

  return `${gist.slice(0, SUMMARY_MAX_LENGTH - 1)}…`;
}

function getTextFromKimiContent(content) {
  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => typeof part === 'string' ? part : part?.text)
      .filter(Boolean)
      .join('\n');
  }

  return '';
}

// Remove host-injected blocks so only genuine user input remains.
function stripSystemBlocks(text) {
  return String(text || '')
    .replace(/<system-reminder>[\s\S]*?(<\/system-reminder>|$)/g, ' ')
    .replace(/<system>[\s\S]*?(<\/system>|$)/g, ' ')
    .trim();
}

function debugLog(...args) {
  if (process.env.PET_DEBUG === '1') {
    console.log('[pet-debug]', ...args);
  }
}

module.exports = {
  summarizeCommand,
  summarizeTaskText,
  getTextFromKimiContent,
  stripSystemBlocks,
  debugLog
};
