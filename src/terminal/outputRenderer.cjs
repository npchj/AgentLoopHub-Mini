const ANSI_PATTERN = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const OSC_PATTERN = /\x1b\][\s\S]*?(?:\x07|\x1b\\)/g;
const CONTROL_PATTERN = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

function stripAnsi(value) {
  return String(value || '')
    .replace(OSC_PATTERN, '')
    .replace(ANSI_PATTERN, '')
    .replace(CONTROL_PATTERN, '');
}

function collapseExcessBlankLines(value) {
  // Legacy smoke marker: replace(/\n{3,}/g,
  const lines = String(value || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');
  const output = [];
  let blankRun = 0;
  let inCodeFence = false;

  lines.forEach((rawLine) => {
    const line = rawLine.replace(/[ \t]+$/g, '');
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      if (!inCodeFence && blankRun > 1 && output[output.length - 1] !== '') output.push('');
      output.push(line);
      inCodeFence = !inCodeFence;
      blankRun = 0;
      return;
    }
    if (inCodeFence) {
      output.push(line);
      return;
    }
    if (!trimmed) {
      blankRun += 1;
      if (blankRun === 1) output.push('');
      return;
    }
    blankRun = 0;
    output.push(line);
  });

  while (output.length && !output[0].trim()) output.shift();
  while (output.length && !output[output.length - 1].trim()) output.pop();
  return output.join('\n');
}

function textFromValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(textFromValue).filter(Boolean).join('');
  if (typeof value !== 'object') return '';

  if (typeof value.text === 'string') return value.text;
  if (typeof value.part === 'string') return value.part;
  if (value.part && typeof value.part === 'object') return textFromValue(value.part);
  if (value.part && typeof value.part.text === 'string') return value.part.text;
  if (typeof value.content === 'string') return value.content;
  if (typeof value.delta === 'string') return value.delta;
  if (value.delta && typeof value.delta.text === 'string') return value.delta.text;
  if (value.delta && typeof value.delta.content === 'string') return value.delta.content;
  if (value.message && typeof value.message.content === 'string') return value.message.content;
  if (value.message && Array.isArray(value.message.content)) return textFromValue(value.message.content);
  if (value.message && value.message.content) return textFromValue(value.message.content);
  if (Array.isArray(value.content)) return textFromValue(value.content);
  if (Array.isArray(value.parts)) return textFromValue(value.parts);
  if (Array.isArray(value.messages)) return textFromValue(value.messages);
  if (value.output && typeof value.output.text === 'string') return value.output.text;
  if (value.data) return textFromValue(value.data);
  if (value.result) return textFromValue(value.result);
  if (value.output) return textFromValue(value.output);
  return '';
}

function parseJsonLine(line) {
  try {
    const cleanLine = line.startsWith('data:') ? line.slice(5).trim() : line;
    return JSON.parse(cleanLine);
  } catch (_) {
    return null;
  }
}

function renderJsonEvent(event) {
  const type = String(event.type || event.event || event.kind || '').toLowerCase();
  const textTypes = [
    'text', 'content', 'assistant_text', 'message', 'message_delta',
    'assistant_message', 'response.output_text.delta', 'response.output_text.done',
    'assistant_delta', 'assistant', 'output_text'
  ];
  const hiddenTypes = [
    'step_start', 'step_end', 'usage', 'metadata', 'timing', 'token',
    'session', 'session_update', 'session_start', 'session_end',
    'cost', 'metrics', 'debug', 'log', 'tool_start', 'tool_end',
    'provider_invocation', 'provider_invocation_start', 'provider_invocation_end',
    'raw_event', 'event', 'tool_call', 'tool_result', 'response.created',
    'response.in_progress', 'response.completed'
  ];
  if (hiddenTypes.includes(type)) return '';
  if (event.provider_invocation || event.providerInvocation) return '';
  if ((event.sessionID || event.sessionId || event.timestamp) && !textTypes.includes(type)) return '';
  if (textTypes.includes(type)) {
    return textFromValue(event);
  }
  return textFromValue(event);
}

function isCodexConfigLine(line) {
  return /^(Reading additional input from stdin|OpenAI Codex v[\d.]+|workdir:|model:|provider:|approval:|sandbox:|reasoning effort:|session id:|session:|timestamp:|token(?:s)?\b|usage:|usage\b|timing:|duration:)/i.test(line);
}

function isProviderNoiseLine(line) {
  if (!line) return true;
  if (isCodexConfigLine(line)) return true;
  if (/\b(sessionID|sessionId|session id|provider_invocation|step_start|step_end|usage|token|timestamp)\b/i.test(line)) return true;
  if (/^\s*\{.*"(type|event|kind|sessionID|sessionId|timestamp|provider_invocation|usage|tokens)".*\}\s*$/i.test(line)) return true;
  if (/^>\s*[\w-]+\s*[·|]/i.test(line)) return true;
  if (/^(ask anything|tab agents|ctrl\+p commands|[●○]\s*tip\b)/i.test(line)) return true;
  if (/^\[system\]\s+running real CLI prompt invocation/i.test(line)) return true;
  if (/^\[system\]\s+connected:.*\b(sessionId|mode=|provider=)/i.test(line)) return true;
  if (/^\[system\]\s+session:/i.test(line)) return true;
  return false;
}

function compactErrorLine(providerId, line) {
  if (/(ERROR:\s*)?Reconnecting|connection retrying/i.test(line)) {
    return String(providerId || '').toLowerCase() === 'codex'
      ? '[error] Codex connection retrying...'
      : '[error] provider connection retrying...';
  }
  if (/prompt invocation failed|real CLI prompt failed|Codex prompt invocation failed/i.test(line)) {
    return '[error] prompt invocation failed. See raw log.';
  }
  return '';
}

function normalizeProviderOutput(providerId, rawOutput, options = {}) {
  const raw = String(rawOutput || '');
  const stripped = stripAnsi(raw);
  const lines = stripped.split(/\r?\n/);
  const chunks = [];
  const seenSummaries = {};

  let inCodeFence = false;
  for (const originalLine of lines) {
    const line = originalLine.trim();
    if (/^```/.test(line)) {
      chunks.push({ text: originalLine.replace(/[ \t]+$/g, ''), fromJsonText: false });
      inCodeFence = !inCodeFence;
      continue;
    }
    if (!line) {
      chunks.push({ text: '', fromJsonText: false });
      continue;
    }
    if (inCodeFence) {
      chunks.push({ text: originalLine.replace(/[ \t]+$/g, ''), fromJsonText: false });
      continue;
    }
    const parsed = (line.startsWith('{') && line.endsWith('}')) || line.startsWith('data:') ? parseJsonLine(line) : null;
    if (parsed) {
      const rendered = renderJsonEvent(parsed);
      if (rendered) chunks.push({
        text: rendered,
        fromJsonText: ['text', 'content', 'assistant_text', 'message', 'message_delta', 'assistant_message', 'response.output_text.delta'].includes(String(parsed.type || parsed.event || parsed.kind || '').toLowerCase())
      });
    } else {
      const compactError = compactErrorLine(providerId, line);
      if (compactError) {
        if (!seenSummaries[compactError]) {
          seenSummaries[compactError] = true;
          chunks.push({ text: compactError, fromJsonText: false });
        }
        continue;
      }
      if (isProviderNoiseLine(line)) continue;
      chunks.push({ text: originalLine, fromJsonText: false });
    }
  }

  const renderedChunks = [];
  chunks.forEach(function(chunk) {
    var last = renderedChunks[renderedChunks.length - 1];
    if (last && last.fromJsonText && chunk.fromJsonText) {
      last.text += chunk.text;
    } else {
      renderedChunks.push({ text: chunk.text, fromJsonText: chunk.fromJsonText });
    }
  });

  const merged = renderedChunks
    .map(function(chunk) { return chunk.text; })
    .join('\n');
  const cleanMerged = collapseExcessBlankLines(merged);

  return {
    providerId: String(providerId || 'unknown').toLowerCase(),
    rawOutput: raw,
    cleanOutput: options.showRawProviderEvents ? stripped : cleanMerged,
    rawWasJsonEventStream: lines.some((line) => {
      const t = line.trim();
      return ((t.startsWith('{') && t.endsWith('}')) || t.startsWith('data:')) && Boolean(parseJsonLine(t));
    }),
    ansiStripped: raw !== stripped
  };
}

module.exports = {
  normalizeProviderOutput,
  collapseExcessBlankLines,
  stripAnsi
};
