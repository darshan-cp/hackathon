/** One conversational turn in the UI */
export interface TranscriptTurn {
  displayName: string;
  speakerKind: 'agent' | 'customer' | 'unknown';
  timeLabel: string | null;
  body: string;
  /** Split from plain prose (no diarization) — speakers/times are heuristic */
  estimated?: boolean;
  /** Seconds from start of recording (for [+MM:SS] style) */
  offsetSec?: number;
}

export interface ParseTranscriptOptions {
  agentName?: string;
  customerName?: string;
}

const RE_NAME_TIME_COLON =
  /^(.+?)\s+\((\d{1,2}:\d{2}(?::\d{2})?)\)\s*:\s*(.*)$/;
const RE_BRACKET_TIME_NAME =
  /^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.+?)\s*:\s*(.*)$/;
const RE_ROLE_COLON = /^(Agent|Customer|Speaker\s*1|Speaker\s*2)\s*:\s*(.*)$/i;
const RE_GENERIC_COLON = /^([^:]+):\s*(.*)$/;

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function speakerKindFromLabel(
  label: string,
  opts: ParseTranscriptOptions
): 'agent' | 'customer' | 'unknown' {
  const L = norm(label);
  const agent = norm(opts.agentName || '');
  const cust = norm(opts.customerName || '');
  if (agent && (L === agent || L.startsWith(`${agent} `) || L.includes('(agent)'))) {
    return 'agent';
  }
  if (cust && (L === cust || L.startsWith(`${cust} `) || L.includes('(customer)'))) {
    return 'customer';
  }
  if (L === 'agent' || L.startsWith('agent ') || L.includes('(agent)')) {
    return 'agent';
  }
  if (L === 'customer' || L.startsWith('customer ') || L.includes('(customer)')) {
    return 'customer';
  }
  if (/^speaker\s*1$/i.test(label.trim())) {
    return 'agent';
  }
  if (/^speaker\s*2$/i.test(label.trim())) {
    return 'customer';
  }
  return 'unknown';
}

function displayNameForLabel(
  label: string,
  kind: 'agent' | 'customer' | 'unknown',
  opts: ParseTranscriptOptions
): string {
  const raw = label.trim();
  if (kind === 'agent' && opts.agentName?.trim()) {
    return opts.agentName.trim();
  }
  if (kind === 'customer' && opts.customerName?.trim()) {
    return opts.customerName.trim();
  }
  if (kind === 'agent') {
    return 'Agent';
  }
  if (kind === 'customer') {
    return 'Customer';
  }
  return raw || 'Speaker';
}

interface TurnStart {
  label: string;
  timeLabel: string | null;
  body: string;
}

function matchTurnStart(line: string): TurnStart | null {
  let m = line.match(RE_NAME_TIME_COLON);
  if (m) {
    return {
      label: m[1].trim(),
      timeLabel: m[2].trim(),
      body: m[3],
    };
  }
  m = line.match(RE_BRACKET_TIME_NAME);
  if (m) {
    return {
      label: m[2].trim(),
      timeLabel: m[1].trim(),
      body: m[3],
    };
  }
  m = line.match(RE_ROLE_COLON);
  if (m) {
    return {
      label: m[1].trim(),
      timeLabel: null,
      body: m[2],
    };
  }
  m = line.match(RE_GENERIC_COLON);
  if (m) {
    const left = m[1].trim();
    const right = m[2];
    if (
      left.length >= 1 &&
      left.length <= 48 &&
      right !== undefined &&
      right.length > 0 &&
      !/^\d+$/.test(left)
    ) {
      return {
        label: left,
        timeLabel: null,
        body: right,
      };
    }
  }
  return null;
}

/**
 * Parse stored transcript text into turns. Supports:
 * - `Name (mm:ss): line` (reference UI)
 * - `[mm:ss] Name: line`
 * - `Agent:` / `Customer:` lines
 * - `Name: line` when name is short (≤ 48 chars) and body non-empty
 * Continuation lines append to the previous turn.
 */
export function parseTranscriptTurns(
  raw: string,
  opts: ParseTranscriptOptions = {}
): TranscriptTurn[] {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) {
    return [];
  }

  const lines = text.split(/\r?\n/);
  const turns: TranscriptTurn[] = [];

  const pushTurn = (
    label: string,
    timeLabel: string | null,
    body: string
  ): void => {
    const b = body.trim();
    if (!label.trim() && !b) {
      return;
    }
    const kind = speakerKindFromLabel(label, opts);
    const displayName = displayNameForLabel(label, kind, opts);
    turns.push({
      displayName,
      speakerKind: kind,
      timeLabel,
      body: b,
    });
  };

  let currentLabel = '';
  let currentTime: string | null = null;
  let currentBody = '';

  const flush = (): void => {
    if (currentLabel || currentBody.trim()) {
      pushTurn(
        currentLabel || 'Transcript',
        currentTime,
        currentBody
      );
    }
    currentLabel = '';
    currentTime = null;
    currentBody = '';
  };

  for (const line of lines) {
    const start = matchTurnStart(line);
    if (start) {
      flush();
      currentLabel = start.label;
      currentTime = start.timeLabel;
      currentBody = start.body;
      continue;
    }
    if (currentLabel || currentBody) {
      currentBody = currentBody ? `${currentBody}\n${line}` : line;
      continue;
    }
    if (line.trim() === '') {
      continue;
    }
    currentBody = line;
  }
  flush();

  return turns.filter((t) => t.body.length > 0);
}

/** When parsing yields nothing useful, show full text as one block */
export function transcriptFallbackTurn(
  raw: string,
  opts: ParseTranscriptOptions
): TranscriptTurn {
  const agent = opts.agentName?.trim();
  const cust = opts.customerName?.trim();
  const name =
    agent && cust ? `${agent} & ${cust}` : agent || cust || 'Conversation';
  return {
    displayName: name,
    speakerKind: 'unknown',
    timeLabel: null,
    body: (raw || '').trim() || 'No transcript yet.',
  };
}
