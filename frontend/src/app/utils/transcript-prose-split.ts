import { TranscriptTurn } from './transcript-parser';

const MIN_CHARS_TO_SPLIT = 140;
const TARGET_CHUNK_MIN = 90;
const TARGET_CHUNK_MAX = 320;
const MAX_TURNS = 48;

function splitRoughSentences(input: string): string[] {
  const t = input.trim();
  if (!t) {
    return [];
  }
  const byNl = t.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  if (byNl.length > 1) {
    const merged: string[] = [];
    for (const line of byNl) {
      merged.push(...splitRoughSentences(line));
    }
    return merged;
  }
  const parts = t.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1) {
    return parts;
  }
  const byComma = t.split(/,\s+/).map((s) => s.trim()).filter(Boolean);
  if (byComma.length >= 4 && t.length > 200) {
    return byComma;
  }
  return [t];
}

function mergeIntoChunks(sentences: string[]): string[] {
  const chunks: string[] = [];
  let buf = '';
  for (const s of sentences) {
    const next = buf ? `${buf} ${s}` : s;
    if (
      buf.length >= TARGET_CHUNK_MIN &&
      next.length > TARGET_CHUNK_MAX
    ) {
      chunks.push(buf.trim());
      buf = s;
    } else {
      buf = next;
    }
  }
  if (buf.trim()) {
    chunks.push(buf.trim());
  }
  return chunks;
}

function shrinkChunks(chunks: string[]): string[] {
  let out = chunks;
  while (out.length > MAX_TURNS && out.length >= 2) {
    const merged: string[] = [];
    for (let i = 0; i < out.length; i += 2) {
      merged.push(
        [out[i], out[i + 1]].filter(Boolean).join(' ')
      );
    }
    out = merged.map((c) => c.trim()).filter(Boolean);
  }
  return out;
}

export interface ProseSplitOptions {
  durationSeconds?: number | null;
  agentName?: string;
  customerName?: string;
}

/**
 * Turn a single block of transcript text (e.g. Whisper) into alternating
 * agent/customer turns with spread timestamps — display-only heuristic.
 */
export function splitProseIntoEstimatedTurns(
  raw: string,
  opts: ProseSplitOptions = {}
): TranscriptTurn[] {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) {
    return [];
  }

  if (text.length < MIN_CHARS_TO_SPLIT) {
    const agent = opts.agentName?.trim() || 'Agent';
    const cust = opts.customerName?.trim() || 'Customer';
    const name =
      agent && cust ? `${agent} & ${cust}` : agent || cust || 'Transcript';
    return [
      {
        displayName: name,
        speakerKind: 'unknown',
        timeLabel: '[00:00]',
        body: text,
        estimated: true,
        offsetSec: 0,
      },
    ];
  }

  const sentences = splitRoughSentences(text);
  let chunks = mergeIntoChunks(sentences);
  chunks = shrinkChunks(chunks);

  const agent = opts.agentName?.trim() || 'Agent';
  const cust = opts.customerName?.trim() || 'Customer';
  const dur =
    opts.durationSeconds != null &&
    Number.isFinite(Number(opts.durationSeconds)) &&
    Number(opts.durationSeconds) > 0
      ? Number(opts.durationSeconds)
      : Math.min(3600, Math.max(45, chunks.length * 14));

  const totalChars = chunks.reduce((a, c) => a + c.length, 0) || 1;
  let cumChars = 0;

  return chunks.map((body, i) => {
    const kind = i % 2 === 0 ? 'agent' : 'customer';
    const offsetSec = Math.floor((cumChars / totalChars) * dur);
    cumChars += body.length;
    const mm = Math.floor(offsetSec / 60);
    const ss = offsetSec % 60;
    const timeLabel = `[${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}]`;
    return {
      displayName: kind === 'agent' ? agent : cust,
      speakerKind: kind,
      timeLabel,
      body,
      estimated: true,
      offsetSec,
    };
  });
}
