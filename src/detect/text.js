'use strict';

function summarizeCommand(command) {
  const text = String(command || '').replace(/\s+/g, ' ').trim();
  if (text.length <= 120) {
    return text;
  }

  return `${text.slice(0, 117)}...`;
}

function summarizeTaskText(text) {
  const normalizedText = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalizedText) {
    return '';
  }

  const segments = normalizedText
    .split(/[。！？!?；;]/)
    .map((segment) => segment.trim())
    .filter(Boolean);
  const strongTaskSegments = segments
    .filter((segment) => /(帮我|你现在|请|please|can you|could you)/i.test(segment));
  const taskLikeSegments = segments
    .filter((segment) => /(帮我|你现在|请|写|生成|翻译|分析|看看|修复|优化|改|做|create|write|generate|translate|analyze|fix|review)/i.test(segment));
  const selectedSegment = strongTaskSegments.at(-1) || taskLikeSegments.at(-1) || normalizedText;

  if (selectedSegment.length <= 120) {
    return selectedSegment;
  }

  return `${selectedSegment.slice(0, 117)}...`;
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

function debugLog(...args) {
  if (process.env.PET_DEBUG === '1') {
    console.log('[pet-debug]', ...args);
  }
}

module.exports = {
  summarizeCommand,
  summarizeTaskText,
  getTextFromKimiContent,
  debugLog
};
