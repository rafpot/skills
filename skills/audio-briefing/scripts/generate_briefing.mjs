#!/usr/bin/env node

import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AUDIT_WING, RATE, auditSeam, inspectChunk, levelChunk, makeJoin, samples, wordBounds } from './seams.mjs';

export const DEFAULT_MODEL_ID = 'eleven_multilingual_v2';
export const DEFAULT_OUTPUT_FORMAT = 'mp3_44100_128';
export const DEFAULT_VOICE_SETTINGS = Object.freeze({
  stability: 0.47,
  similarity_boost: 0.78,
  style: 0,
  use_speaker_boost: true,
  speed: 1.0,
});
export const DEFAULT_PARAGRAPH_PAUSE_MS = 450;
export const DEFAULT_CHAPTER_PAUSE_MS = 900;
export const DEFAULT_SPLIT_PAUSE_MS = 220;
export const DEFAULT_TARGET_LUFS = -16;
export const DEFAULT_MAX_CHUNK_CHARS = 1500;
export const HARD_MAX_CHUNK_CHARS = 4500;
// ElevenLabs request IDs expire after ~2 hours; use 90 minutes as a safe freshness window.
export const REQUEST_ID_FRESHNESS_MS = 90 * 60 * 1000;
export const DEFAULT_ELEVENLABS_BASE_URL = 'https://api.elevenlabs.io';
export const DEFAULT_CONFIG_PATH = path.join(os.homedir(), '.config', 'audio-briefing', 'config.json');
export const DEFAULT_OUTPUT_DIR = path.join(os.homedir(), 'Downloads');

const BLOCKED_SECRET_FLAGS = new Set([
  '--api-key',
  '--key',
  '--token',
  '--secret',
  '--xi-api-key',
]);

const SECRET_PATTERNS = [
  { label: 'API secret key (sk_ / sk-)', regex: /\bsk[-_][A-Za-z0-9_-]{16,}\b/ },
  { label: 'Restricted/publishable key (rk_ / pk_live_)', regex: /\b(?:rk_(?:live|test)|pk_live)_[A-Za-z0-9_-]{16,}\b/ },
  { label: 'JWT token', regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { label: 'GitHub token', regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { label: 'Slack token', regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { label: 'AWS access key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: 'Private key block', regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { label: 'Bearer token', regex: /\bBearer\s+[A-Za-z0-9._-]{20,}\b/ },
];

const SPOKEN_ARTIFACT_PATTERNS = [
  { code: 'url', label: 'raw URL', regex: /\bhttps?:\/\/\S+/i },
  { code: 'code_fence', label: 'code fence', regex: /```/ },
  { code: 'inline_code', label: 'backtick code formatting', regex: /`[^`]+`/ },
  { code: 'markdown_heading', label: 'markdown heading', regex: /(^|\n)\s*#{1,6}\s+\S/ },
  { code: 'markdown_bold', label: 'markdown bold syntax', regex: /\*\*[^*]+\*\*/ },
  { code: 'markdown_table', label: 'markdown table pipes', regex: /\|[^|\n]+\|/ },
  { code: 'hex_hash', label: 'long hex hash/SHA', regex: /\b[0-9a-f]{16,}\b/i },
  { code: 'file_path', label: 'raw file path', regex: /(^|\s)(?:~\/|\/)[A-Za-z0-9._-]+\/[A-Za-z0-9._/-]+/ },
];

export function sanitizeSecret(text, secret) {
  const input = String(text ?? '');
  if (!secret || secret.length < 6) {
    return input;
  }
  return input.split(secret).join('[REDACTED]');
}

export function slugify(text) {
  const slug = String(text ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug || 'audio-briefing';
}

export function formatLocalDateStamp(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDuration(seconds) {
  const safeSeconds = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(safeSeconds / 3600);
  const mins = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function escapeFfmetadataValue(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/=/g, '\\=')
    .replace(/;/g, '\\;')
    .replace(/#/g, '\\#')
    .replace(/\r?\n/g, '\\\n');
}

export function isLoopbackUrl(urlString) {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }
  return (
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '::1')
  );
}

export function validateApiBaseUrl(urlString) {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    throw new Error(`Invalid --api-base-url: "${urlString}".`);
  }
  const isOfficial = parsed.protocol === 'https:' && parsed.hostname === 'api.elevenlabs.io';
  if (!isOfficial && !isLoopbackUrl(urlString)) {
    throw new Error(
      `Refusing --api-base-url "${urlString}": only https://api.elevenlabs.io or a loopback address (127.0.0.1 / localhost) is permitted.`
    );
  }
}

export function splitParagraphText(text, maxChars = DEFAULT_MAX_CHUNK_CHARS) {
  const cleaned = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return [];
  }
  const limit = Math.min(Math.max(200, maxChars), HARD_MAX_CHUNK_CHARS);
  if (cleaned.length <= limit) {
    return [cleaned];
  }

  // Split ONLY on whitespace after sentence-ending punctuation (optionally followed by closing quotes/parens)
  // so dots inside decimals ("Engine 3.2"), domains ("app.example.com"), or quotes ('"stop."') never drop text.
  const sentences = cleaned.split(/(?<=[.!?]["')\]»”’]*)\s+/).filter((s) => s.length > 0);
  const parts = [];
  let current = '';

  const pushOversized = (segment) => {
    const words = segment.trim().split(/\s+/);
    let buf = '';
    for (const word of words) {
      if (word.length > limit) {
        throw new Error(`A word exceeds the ${limit}-character chunk limit. Rewrite it before synthesis.`);
      }
      if (!buf) {
        buf = word;
      } else if (buf.length + 1 + word.length <= limit) {
        buf = `${buf} ${word}`;
      } else {
        parts.push(buf);
        buf = word;
      }
    }
    if (buf) {
      parts.push(buf);
    }
  };

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;
    if (sentence.length > limit) {
      if (current) {
        parts.push(current);
        current = '';
      }
      pushOversized(sentence);
      continue;
    }
    if (!current) {
      current = sentence;
    } else if (current.length + 1 + sentence.length <= limit) {
      current = `${current} ${sentence}`;
    } else {
      parts.push(current);
      current = sentence;
    }
  }
  if (current) {
    parts.push(current);
  }

  if (parts.join(' ') !== cleaned) {
    throw new Error('Internal error: splitParagraphText altered paragraph content.');
  }

  return parts;
}

export function normalizeBriefingInput(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Briefing input must be a JSON object.');
  }
  const title = String(raw.title ?? '').trim();
  if (!title) {
    throw new Error('Briefing JSON requires a non-empty "title".');
  }
  if (!Array.isArray(raw.sections) || raw.sections.length === 0) {
    throw new Error('Briefing JSON requires a non-empty "sections" array.');
  }

  const sections = raw.sections.map((section, idx) => {
    if (!section || typeof section !== 'object') {
      throw new Error(`Section ${idx + 1} must be an object.`);
    }
    const sectionTitle = String(section.title ?? '').trim();
    if (!sectionTitle) {
      throw new Error(`Section ${idx + 1} requires a non-empty "title".`);
    }
    if (!Array.isArray(section.paragraphs)) {
      throw new Error(`Section ${idx + 1} ("${sectionTitle}") requires a "paragraphs" array.`);
    }
    const paragraphs = section.paragraphs
      .map((p) => String(p ?? '').trim())
      .filter((p) => p.length > 0);
    if (paragraphs.length === 0) {
      throw new Error(`Section ${idx + 1} ("${sectionTitle}") has no non-empty paragraphs.`);
    }
    return { title: sectionTitle, paragraphs };
  });

  const voiceSettings = {
    ...DEFAULT_VOICE_SETTINGS,
    ...(raw.voiceSettings && typeof raw.voiceSettings === 'object' ? raw.voiceSettings : {}),
  };

  return {
    title,
    outputFilename: raw.outputFilename ? String(raw.outputFilename).trim() : null,
    voiceId: raw.voiceId ? String(raw.voiceId).trim() : null,
    modelId: raw.modelId ? String(raw.modelId).trim() : null,
    outputFormat: raw.outputFormat ? String(raw.outputFormat).trim() : null,
    voiceSettings,
    paragraphPauseMs: Number.isFinite(raw.paragraphPauseMs) ? Number(raw.paragraphPauseMs) : DEFAULT_PARAGRAPH_PAUSE_MS,
    chapterPauseMs: Number.isFinite(raw.chapterPauseMs) ? Number(raw.chapterPauseMs) : DEFAULT_CHAPTER_PAUSE_MS,
    splitPauseMs: Number.isFinite(raw.splitPauseMs) ? Number(raw.splitPauseMs) : DEFAULT_SPLIT_PAUSE_MS,
    targetLufs: Number.isFinite(raw.targetLufs) ? Number(raw.targetLufs) : DEFAULT_TARGET_LUFS,
    maxChunkChars: Number.isFinite(raw.maxChunkChars) ? Number(raw.maxChunkChars) : DEFAULT_MAX_CHUNK_CHARS,
    sections,
  };
}

export function lintBriefingScript(briefing) {
  const errors = [];
  const warnings = [];

  for (let sIdx = 0; sIdx < briefing.sections.length; sIdx += 1) {
    const section = briefing.sections[sIdx];
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.regex.test(section.title)) {
        errors.push(`Section ${sIdx + 1} title appears to contain a secret (${pattern.label}). Remove it before synthesis.`);
      }
    }
    for (let pIdx = 0; pIdx < section.paragraphs.length; pIdx += 1) {
      const text = section.paragraphs[pIdx];
      for (const pattern of SECRET_PATTERNS) {
        if (pattern.regex.test(text)) {
          errors.push(
            `Section ${sIdx + 1} ("${section.title}"), paragraph ${pIdx + 1} appears to contain a secret (${pattern.label}). Remove it before synthesis.`
          );
        }
      }
      for (const artifact of SPOKEN_ARTIFACT_PATTERNS) {
        if (artifact.regex.test(text)) {
          warnings.push({
            code: artifact.code,
            sectionIndex: sIdx,
            paragraphIndex: pIdx,
            message: `Section ${sIdx + 1} ("${section.title}"), paragraph ${pIdx + 1} contains ${artifact.label}; rewrite for natural speech.`,
          });
        }
      }
    }
  }

  return { errors, warnings };
}

export function buildChunks(briefing) {
  const chunks = [];
  let index = 0;

  for (let sIdx = 0; sIdx < briefing.sections.length; sIdx += 1) {
    const section = briefing.sections[sIdx];
    for (let pIdx = 0; pIdx < section.paragraphs.length; pIdx += 1) {
      const parts = splitParagraphText(section.paragraphs[pIdx], briefing.maxChunkChars);
      for (let partIdx = 0; partIdx < parts.length; partIdx += 1) {
        const isChapterStart = pIdx === 0 && partIdx === 0;
        let pauseBeforeMs = 0;
        if (index > 0) {
          if (isChapterStart) {
            pauseBeforeMs = briefing.chapterPauseMs;
          } else if (partIdx === 0) {
            pauseBeforeMs = briefing.paragraphPauseMs;
          } else {
            pauseBeforeMs = briefing.splitPauseMs;
          }
        }
        chunks.push({
          index,
          sectionIndex: sIdx,
          sectionTitle: section.title,
          paragraphIndex: pIdx,
          partIndex: partIdx,
          isChapterStart,
          pauseBeforeMs,
          text: parts[partIdx],
        });
        index += 1;
      }
    }
  }

  return chunks;
}

export function selectContinuityContext(priorRecords, previousChunkText, nowMs = Date.now()) {
  if (priorRecords.length === 0) {
    return { previousRequestIds: [], previousText: null };
  }

  const lastPrior = priorRecords[priorRecords.length - 1];
  const isFresh = (rec) =>
    Boolean(rec?.requestId) &&
    Number.isFinite(rec?.synthesizedAtMs) &&
    nowMs - rec.synthesizedAtMs <= REQUEST_ID_FRESHNESS_MS;

  if (isFresh(lastPrior)) {
    const freshIds = priorRecords
      .slice(-3)
      .filter((rec) => isFresh(rec))
      .map((rec) => rec.requestId);
    return { previousRequestIds: freshIds, previousText: null };
  }

  return {
    previousRequestIds: [],
    previousText: previousChunkText ? previousChunkText.slice(-1000) : null,
  };
}

export function buildFfmetadata({ title, date, artist = 'Audio Briefing', comment = '', chapters }) {
  const lines = [
    ';FFMETADATA1',
    `title=${escapeFfmetadataValue(title)}`,
    `artist=${escapeFfmetadataValue(artist)}`,
    `date=${escapeFfmetadataValue(date)}`,
  ];
  if (comment) {
    lines.push(`comment=${escapeFfmetadataValue(comment)}`);
  }
  lines.push('');

  for (const chapter of chapters) {
    lines.push('[CHAPTER]');
    lines.push('TIMEBASE=1/1000');
    lines.push(`START=${Math.round(chapter.startMs)}`);
    lines.push(`END=${Math.round(chapter.endMs)}`);
    lines.push(`title=${escapeFfmetadataValue(chapter.title)}`);
    lines.push('');
  }

  return lines.join('\n');
}

export function parseLoudnormJson(stderrText) {
  const text = String(stderrText ?? '');
  const endIdx = text.lastIndexOf('}');
  if (endIdx === -1) return null;
  const startIdx = text.lastIndexOf('{', endIdx);
  if (startIdx === -1) return null;
  try {
    const parsed = JSON.parse(text.slice(startIdx, endIdx + 1));
    const inputI = Number.parseFloat(parsed.input_i);
    const inputTp = Number.parseFloat(parsed.input_tp);
    const inputLra = Number.parseFloat(parsed.input_lra);
    const inputThresh = Number.parseFloat(parsed.input_thresh);
    const outputI = Number.parseFloat(parsed.output_i);
    const outputTp = Number.parseFloat(parsed.output_tp);
    const targetOffset = Number.parseFloat(parsed.target_offset);
    return {
      raw: parsed,
      inputI,
      inputTp,
      inputLra,
      inputThresh,
      outputI: Number.isFinite(outputI) ? outputI : null,
      outputTp: Number.isFinite(outputTp) ? outputTp : null,
      normalizationType: parsed.normalization_type ? String(parsed.normalization_type) : null,
      targetOffset,
      isFiniteMeasurement:
        Number.isFinite(inputI) &&
        Number.isFinite(inputTp) &&
        Number.isFinite(inputLra) &&
        Number.isFinite(inputThresh) &&
        Number.isFinite(targetOffset) &&
        inputI > -70,
    };
  } catch {
    return null;
  }
}

export function evaluateAlignment(text, alignment, durationSec) {
  const warnings = [];
  const trimmedText = String(text ?? '').trim();
  const nonWsLen = trimmedText.replace(/\s+/g, '').length;

  if (!alignment || !Array.isArray(alignment.characters) || alignment.characters.length === 0) {
    return {
      present: false,
      charCount: 0,
      lastEndSec: null,
      coverageRatio: null,
      warnings: ['No alignment timestamps returned for chunk.'],
    };
  }

  const chars = alignment.characters;
  const endTimes = Array.isArray(alignment.character_end_times_seconds)
    ? alignment.character_end_times_seconds
    : [];

  let lastNonWsIdx = -1;
  let alignedNonWs = 0;
  for (let i = 0; i < chars.length; i += 1) {
    if (String(chars[i]).trim().length > 0) {
      alignedNonWs += 1;
      lastNonWsIdx = i;
    }
  }

  const lastEndSec =
    lastNonWsIdx >= 0 && Number.isFinite(endTimes[lastNonWsIdx])
      ? Number(endTimes[lastNonWsIdx])
      : null;

  const coverageRatio = nonWsLen > 0 ? alignedNonWs / nonWsLen : 1;
  if (nonWsLen >= 20 && coverageRatio < 0.75) {
    warnings.push(`Alignment covers only ${(coverageRatio * 100).toFixed(0)}% of non-whitespace characters.`);
  }
  if (lastEndSec !== null && durationSec >= 2 && lastEndSec < durationSec * 0.45) {
    warnings.push(
      `Alignment ends early at ${lastEndSec.toFixed(2)}s out of ${durationSec.toFixed(2)}s audio.`
    );
  }
  if (trimmedText.length >= 60 && durationSec > 0) {
    const charsPerSec = trimmedText.length / durationSec;
    if (charsPerSec < 4 || charsPerSec > 35) {
      warnings.push(
        `Unusual speech rate (${charsPerSec.toFixed(1)} chars/s for ${trimmedText.length} chars in ${durationSec.toFixed(2)}s).`
      );
    }
  }

  return {
    present: true,
    charCount: chars.length,
    lastEndSec,
    coverageRatio,
    warnings,
  };
}

export function detectSpeechRateOutliers(chunkResults) {
  const candidates = chunkResults
    .filter((c) => c.chars >= 40 && Number.isFinite(c.durationSec) && c.durationSec > 0)
    .map((c) => ({ index: c.index, rate: c.chars / c.durationSec, chars: c.chars, durationSec: c.durationSec }));

  if (candidates.length < 3) {
    return [];
  }

  const sortedRates = candidates.map((c) => c.rate).sort((a, b) => a - b);
  const mid = Math.floor(sortedRates.length / 2);
  const median =
    sortedRates.length % 2 === 1
      ? sortedRates[mid]
      : (sortedRates[mid - 1] + sortedRates[mid]) / 2;

  const warnings = [];
  for (const item of candidates) {
    if (item.rate < median * 0.6 || item.rate > median * 1.55) {
      warnings.push(
        `Chunk ${item.index + 1}: speech rate ${item.rate.toFixed(1)} chars/s deviates sharply from run median ${median.toFixed(1)} chars/s (possible truncation or drag).`
      );
    }
  }
  return warnings;
}

export function loadConfig(configPath = DEFAULT_CONFIG_PATH) {
  if (!fs.existsSync(configPath)) {
    return null;
  }
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw);
  validateConfigObject(parsed);
  return parsed;
}

export function validateConfigObject(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Config must be a JSON object.');
  }
  const serialized = JSON.stringify(config);
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.regex.test(serialized)) {
      throw new Error(`Refusing config containing a raw secret (${pattern.label}). Store only a 1Password op:// reference or Keychain pointer.`);
    }
  }
  if (config.secretProvider && config.secretProvider !== '1password' && config.secretProvider !== 'keychain') {
    throw new Error(`Unsupported secretProvider "${config.secretProvider}". Expected "1password" or "keychain".`);
  }
  if (config.secretProvider === '1password') {
    if (!config.opRef || !String(config.opRef).startsWith('op://')) {
      throw new Error('1Password config requires "opRef" starting with "op://".');
    }
  }
  if (config.secretProvider === 'keychain') {
    if (!config.keychainService || !String(config.keychainService).trim()) {
      throw new Error('Keychain config requires a non-empty "keychainService".');
    }
  }
}

export function saveConfig(config, configPath = DEFAULT_CONFIG_PATH) {
  validateConfigObject(config);
  const dir = path.dirname(configPath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  fs.chmodSync(configPath, 0o600);
}

export function resolveApiKey(config, { mockAuth = false, apiBaseUrl = DEFAULT_ELEVENLABS_BASE_URL } = {}) {
  validateApiBaseUrl(apiBaseUrl);

  if (mockAuth) {
    if (!isLoopbackUrl(apiBaseUrl)) {
      throw new Error('--mock-auth is only permitted with a loopback --api-base-url (127.0.0.1 / localhost).');
    }
    return 'mock-loopback-key';
  }

  if (!config || !config.secretProvider) {
    throw new Error(
      `No credential configuration found at ${DEFAULT_CONFIG_PATH}. Run with --configure-1password or --configure-keychain (see references/setup.md).`
    );
  }

  if (config.secretProvider === '1password') {
    const args = ['read', '--no-newline'];
    if (config.opAccount) {
      args.push('--account', String(config.opAccount));
    }
    args.push(String(config.opRef));
    try {
      const secret = execFileSync('op', args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
      if (!secret) {
        throw new Error('1Password returned an empty value for the configured reference.');
      }
      return secret;
    } catch (err) {
      const detail = err?.stderr ? String(err.stderr).trim() : err?.message || String(err);
      throw new Error(`Failed to read ElevenLabs key from 1Password (${config.opRef}): ${detail}`);
    }
  }

  if (config.secretProvider === 'keychain') {
    const args = ['find-generic-password', '-w', '-s', String(config.keychainService)];
    if (config.keychainAccount) {
      args.push('-a', String(config.keychainAccount));
    }
    try {
      const secret = execFileSync('security', args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
      if (!secret) {
        throw new Error('macOS Keychain returned an empty password.');
      }
      return secret;
    } catch (err) {
      const detail = err?.stderr ? String(err.stderr).trim() : err?.message || String(err);
      throw new Error(`Failed to read ElevenLabs key from macOS Keychain (${config.keychainService}): ${detail}`);
    }
  }

  throw new Error(`Unsupported secretProvider "${config.secretProvider}".`);
}

function execSpawn(cmd, args) {
  const res = spawnSync(cmd, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) {
    if (res.error.code === 'ENOENT') {
      return {
        status: 127,
        notFound: true,
        stdout: '',
        stderr: `${cmd}: not found`,
      };
    }
    throw new Error(`Failed to run ${cmd}: ${res.error.message}`);
  }
  return {
    status: res.status ?? 1,
    notFound: false,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
  };
}

export function checkBinaryAvailable(name, versionArg = '-version') {
  const res = execSpawn(name, [versionArg]);
  return !res.notFound && res.status === 0;
}

export function ffprobeJson(filePath) {
  const res = execSpawn('ffprobe', [
    '-v',
    'error',
    '-show_format',
    '-show_streams',
    '-show_chapters',
    '-print_format',
    'json',
    filePath,
  ]);
  if (res.status !== 0) {
    throw new Error(`ffprobe failed on ${filePath}: ${res.stderr.trim()}`);
  }
  return JSON.parse(res.stdout);
}

function resolveUniqueOutputPath(desiredPath, overwrite = false) {
  if (overwrite || !fs.existsSync(desiredPath)) {
    return desiredPath;
  }
  const parsed = path.parse(desiredPath);
  for (let n = 2; n < 1000; n += 1) {
    const candidate = path.join(parsed.dir, `${parsed.name}-${n}${parsed.ext}`);
    if (!fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Could not find an unused output path near ${desiredPath}.`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function synthesizeChunk({
  apiBaseUrl,
  apiKey,
  voiceId,
  modelId,
  outputFormat,
  voiceSettings,
  text,
  previousRequestIds,
  previousText,
  nextText,
  maxRetries = 3,
}) {
  validateApiBaseUrl(apiBaseUrl);
  const endpoint = `${apiBaseUrl.replace(/\/+$/, '')}/v1/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=${encodeURIComponent(outputFormat)}`;

  const payload = {
    text,
    model_id: modelId,
    voice_settings: voiceSettings,
  };
  if (previousRequestIds.length > 0) {
    payload.previous_request_ids = previousRequestIds.slice(-3);
  } else if (previousText) {
    payload.previous_text = previousText.slice(-1000);
  }
  if (nextText) {
    payload.next_text = nextText.slice(0, 1000);
  }

  let lastError = null;
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        const requestId = response.headers.get('request-id') || null;
        const costRaw = response.headers.get('character-cost');
        let characterCost = null;
        if (costRaw !== null && costRaw.trim() !== '') {
          const parsedCost = Number(costRaw.trim());
          if (Number.isFinite(parsedCost)) {
            characterCost = parsedCost;
          }
        }

        let data;
        try {
          data = await response.json();
        } catch {
          const bodyErr = new Error('ElevenLabs returned HTTP 200 with invalid JSON body.');
          bodyErr.nonRetryable = true;
          bodyErr.characterCost = characterCost;
          throw bodyErr;
        }

        if (!data || typeof data.audio_base64 !== 'string' || data.audio_base64.length === 0) {
          const bodyErr = new Error('ElevenLabs response did not contain audio_base64.');
          bodyErr.nonRetryable = true;
          bodyErr.characterCost = characterCost;
          throw bodyErr;
        }

        const audioBuffer = Buffer.from(data.audio_base64, 'base64');
        if (audioBuffer.length === 0) {
          const bodyErr = new Error('Decoded audio buffer from ElevenLabs is empty.');
          bodyErr.nonRetryable = true;
          bodyErr.characterCost = characterCost;
          throw bodyErr;
        }

        return {
          audioBuffer,
          requestId,
          characterCost,
          // The original character sequence can be checked against the actual request.
          alignment: data.alignment ?? data.normalized_alignment ?? null,
        };
      }

      const bodySnippet = sanitizeSecret((await response.text()).slice(0, 400), apiKey);
      if (response.status === 401 || response.status === 403) {
        const authErr = new Error(
          `ElevenLabs rejected authentication (HTTP ${response.status}). Check that your API key is valid and has Text-to-Speech permission. ${bodySnippet}`
        );
        authErr.nonRetryable = true;
        throw authErr;
      }

      const retryable = response.status === 429 || response.status >= 500;
      lastError = new Error(`ElevenLabs HTTP ${response.status}: ${bodySnippet}`);
      if (!retryable || attempt === maxRetries) {
        lastError.nonRetryable = true;
        throw lastError;
      }

      const retryAfterSec = Number(response.headers.get('retry-after'));
      const delayMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? Math.min(retryAfterSec * 1000, 15000)
        : 800 * 2 ** (attempt - 1);
      await sleep(delayMs);
    } catch (err) {
      const safeErr = new Error(sanitizeSecret(err?.message || String(err), apiKey));
      safeErr.nonRetryable = Boolean(err?.nonRetryable);
      if (Number.isFinite(err?.characterCost)) {
        safeErr.characterCost = err.characterCost;
      }
      lastError = safeErr;
      if (safeErr.nonRetryable || attempt === maxRetries) {
        throw safeErr;
      }
      await sleep(800 * 2 ** (attempt - 1));
    }
  }

  throw lastError ?? new Error('Synthesis failed after retries.');
}

const PCM_FORMAT = ['-f', 'f32le', '-ar', String(RATE), '-ac', '1'];

function decodeChunk(file) {
  const result = spawnSync('ffmpeg', [
    '-v', 'error', '-xerror', '-i', file, ...PCM_FORMAT, 'pipe:1',
  ], { maxBuffer: 128 * 1024 * 1024 });
  if (result.status !== 0 || result.stderr.length || !result.stdout.length) {
    throw new Error(`cannot decode ${path.basename(file)}: ${result.error?.message ?? result.stderr}`);
  }
  const bytes = result.stdout;
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
}

function loudness(input, target) {
  const isFile = typeof input === 'string';
  const result = spawnSync('ffmpeg', [
    '-hide_banner', ...PCM_FORMAT, '-i', isFile ? input : 'pipe:0',
    '-af', `loudnorm=I=${target}:TP=-2:LRA=11:print_format=json`, '-f', 'null', '-',
  ], { input: isFile ? undefined : input, encoding: 'utf8' });
  const measurement = parseLoudnormJson(result.stderr);
  if (result.status !== 0 || !measurement?.isFiniteMeasurement || measurement.inputI < -60) {
    throw new Error('Audio is too short, silent or invalid for reliable loudness measurement.');
  }
  return measurement;
}

function masterTrack(trackPath, metadataPath, outputPath, target) {
  const stats = loudness(trackPath, target);
  const filter = [
    `loudnorm=I=${target}:TP=-2:LRA=11:measured_I=${stats.inputI}:measured_TP=${stats.inputTp}` +
      `:measured_LRA=${stats.inputLra}:measured_thresh=${stats.inputThresh}:offset=${stats.targetOffset}:linear=true:print_format=json`,
    'aresample=44100:osf=s16:dither_method=triangular',
  ].join(',');
  const result = execSpawn('ffmpeg', [
    '-y', '-hide_banner', ...PCM_FORMAT, '-i', trackPath, '-i', metadataPath,
    '-map', '0:a', '-map_metadata', '1', '-map_chapters', '1',
    '-af', filter, '-c:a', 'libmp3lame', '-b:a', '128k',
    '-id3v2_version', '3', '-write_id3v1', '1', outputPath,
  ]);
  const mastered = parseLoudnormJson(result.stderr);
  if (result.status !== 0 || !Number.isFinite(mastered?.outputI)) {
    throw new Error(`FFmpeg final MP3 assembly failed: ${result.stderr.trim()}`);
  }
  return mastered.normalizationType;
}

function readPcm(file, start, end) {
  const buffer = new Float32Array(end - start);
  const fd = fs.openSync(file, 'r');
  try {
    if (fs.readSync(fd, buffer, 0, buffer.byteLength, start * 4) !== buffer.byteLength) {
      throw new Error('Incomplete PCM verification window.');
    }
    return buffer;
  } finally {
    fs.closeSync(fd);
  }
}

function verifyEncoded({ output, track, decoded, chunks, seams, totalSamples, target }) {
  const result = execSpawn('ffmpeg', ['-y', '-v', 'error', '-xerror', '-i', output, ...PCM_FORMAT, decoded]);
  if (result.status !== 0 || result.stderr.trim()) {
    throw new Error(`Final MP3 decode verification failed: ${result.stderr.trim()}`);
  }
  if (seams.length !== chunks.length - 1) throw new Error('Incomplete join timeline.');
  const count = fs.statSync(decoded).size / 4;
  if (Math.abs(count - totalSamples) > samples(2)) {
    throw new Error(`Decoded MP3 length changed by ${count - totalSamples} samples. Check the master and encoder delay.`);
  }
  // Read small, sample-addressed windows from one full decode. Seeking in an
  // MP3 separately per join loses the decoder's bit reservoir and gapless trim.
  const reports = [];
  const problems = [];
  for (const seam of seams) {
    const start = Math.max(0, seam.leftEnd - AUDIT_WING);
    const end = Math.min(count, totalSamples, seam.rightStart + AUDIT_WING);
    try {
      reports.push(auditSeam(seam, readPcm(track, start, end), readPcm(decoded, start, end), start));
    } catch (err) {
      problems.push(`${seam.kind} join ${seam.leftChunk} → ${seam.rightChunk} at ${(seam.leftEnd / RATE).toFixed(3)}s: ${err.message}`);
    }
  }
  if (problems.length) {
    throw new Error(`Review required in assembled.mp3 (unverified):\n- ${problems.join('\n- ')}\nListen to both source chunks before deciding on a replacement.`);
  }
  const measured = loudness(decoded, target);
  if (Math.abs(measured.inputI - target) > 1.5 || measured.inputTp > 0) {
    throw new Error(`Review final level: ${measured.inputI} LUFS, ${measured.inputTp} dBTP.`);
  }
  for (const chunk of chunks) {
    const audio = readPcm(decoded, chunk.start, Math.min(count, chunk.end));
    chunk.outputLufs = loudness(audio, target).inputI;
  }
  return { seams: reports, loudnessLufs: measured.inputI, truePeakDb: measured.inputTp };
}

function verifyWhisperTranscript(mp3Path, modelPath, chunks) {
  if (!fs.existsSync(modelPath)) {
    return {
      ran: false,
      warnings: [`Whisper model not found at ${modelPath}; skipped transcript verification.`],
    };
  }
  const res = execSpawn('whisper-cli', [
    '-m',
    modelPath,
    '-f',
    mp3Path,
    '--no-timestamps',
    '--no-prints',
  ]);
  if (res.status !== 0) {
    return {
      ran: false,
      warnings: [`whisper-cli failed: ${res.stderr.trim()}`],
    };
  }

  const normalizeWords = (s) =>
    String(s ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9'\s]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2);

  const expectedWords = normalizeWords(chunks.map((c) => c.text).join(' '));
  const transcriptWords = new Set(normalizeWords(res.stdout));
  const matched = expectedWords.filter((w) => transcriptWords.has(w)).length;
  const wordRecall = expectedWords.length > 0 ? matched / expectedWords.length : 1;

  const warnings = [];
  if (wordRecall < 0.7) {
    warnings.push(`Whisper transcript word recall was low (${(wordRecall * 100).toFixed(0)}%).`);
  }

  return {
    ran: true,
    wordRecall,
    warnings,
  };
}

export async function generateBriefing(options) {
  const {
    inputPath,
    outputPath: explicitOutputPath,
    overwrite = false,
    workDir: explicitWorkDir,
    keepWorkDir = false,
    cacheOnly = false,
    voiceIdOverride = null,
    modelIdOverride = null,
    configPath = DEFAULT_CONFIG_PATH,
    strictScript = false,
    dryRun = false,
    whisperModelOverride = null,
    disableWhisper = false,
    apiBaseUrl = DEFAULT_ELEVENLABS_BASE_URL,
    mockAuth = false,
  } = options;

  validateApiBaseUrl(apiBaseUrl);

  const rawJson = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const briefing = normalizeBriefingInput(rawJson);
  const lint = lintBriefingScript(briefing);

  if (lint.errors.length > 0) {
    throw new Error(`Pre-flight secret check failed:\n- ${lint.errors.join('\n- ')}`);
  }
  if (strictScript && lint.warnings.length > 0) {
    throw new Error(
      `Pre-flight spoken-script check failed (--strict-script):\n- ${lint.warnings.map((w) => w.message).join('\n- ')}`
    );
  }

  const config = loadConfig(configPath);
  const voiceId = voiceIdOverride || briefing.voiceId || config?.defaultVoiceId || null;
  const modelId = modelIdOverride || briefing.modelId || DEFAULT_MODEL_ID;
  const outputFormat = briefing.outputFormat || DEFAULT_OUTPUT_FORMAT;
  const outputDir = config?.outputDir || DEFAULT_OUTPUT_DIR;
  const whisperModel = disableWhisper ? null : whisperModelOverride || config?.whisperModel || null;

  const chunks = buildChunks(briefing);
  if (chunks.some(chunk => chunk.index && chunk.pauseBeforeMs < 20)) {
    throw new Error('Each join needs at least 20 ms for two quiet margins. Increase the pause before synthesis.');
  }
  const totalInputChars = chunks.reduce((sum, c) => sum + c.text.length, 0);
  const dateStamp = formatLocalDateStamp();
  const slug = slugify(briefing.title);

  const rawOutputName = briefing.outputFilename
    ? path.basename(briefing.outputFilename)
    : `${slug}-${dateStamp}.mp3`;
  const finalOutputName = rawOutputName.toLowerCase().endsWith('.mp3') ? rawOutputName : `${rawOutputName}.mp3`;
  const desiredOutputPath = explicitOutputPath
    ? path.resolve(explicitOutputPath)
    : path.join(outputDir, finalOutputName);
  const outputPath = resolveUniqueOutputPath(desiredOutputPath, overwrite);

  if (dryRun) {
    return {
      dryRun: true,
      title: briefing.title,
      voiceId,
      modelId,
      outputFormat,
      voiceSettings: briefing.voiceSettings,
      outputPath,
      credentialsConfigured: Boolean(config?.secretProvider),
      secretProvider: config?.secretProvider ?? null,
      sectionCount: briefing.sections.length,
      chunkCount: chunks.length,
      totalInputChars,
      estimatedMinutes: Number((totalInputChars / 900).toFixed(1)),
      lintWarnings: lint.warnings,
      chunks: chunks.map((c) => ({
        index: c.index,
        sectionTitle: c.sectionTitle,
        chars: c.text.length,
        pauseBeforeMs: c.pauseBeforeMs,
        sendsNextText: chunks[c.index + 1]?.partIndex > 0,
      })),
    };
  }

  if (!voiceId) {
    throw new Error(
      `No ElevenLabs voice ID configured. Save a default with --set-voice-id "<VOICE_ID>" or pass --voice-id "<VOICE_ID>" (see references/setup.md).`
    );
  }

  if (!checkBinaryAvailable('ffmpeg') || !checkBinaryAvailable('ffprobe')) {
    throw new Error('Both ffmpeg and ffprobe must be installed and on PATH.');
  }

  let apiKey; // Only resolve credentials on a real cache miss.

  // Key workDir on title + voice + model (not full text) so editing a late paragraph reuses earlier chunks.
  const jobFingerprint = crypto
    .createHash('sha256')
    .update(JSON.stringify({ title: briefing.title, voiceId, modelId }))
    .digest('hex')
    .slice(0, 10);

  const workDir = explicitWorkDir
    ? path.resolve(explicitWorkDir)
    : path.join(os.tmpdir(), `audio-briefing-${slug}-${jobFingerprint}`);
  fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });

  const priorRecords = [];
  const chunkResults = [];
  const verificationWarnings = lint.warnings.map((w) => w.message);
  let totalCredits = 0;
  let creditsThisRun = 0;
  let missingCostHeaderChunks = 0;
  let cachedChunksCount = 0;
  let previousClip = null;
  const scratch = fs.mkdtempSync(path.join(workDir, 'pcm-'));
  const track = path.join(scratch, 'track.f32le');
  const decoded = path.join(scratch, 'decoded.f32le');
  const seams = [];
  let cursor = 0;

  try {
    for (let i = 0; i < chunks.length; i += 1) {
      const chunk = chunks[i];
      const previousChunkText = i > 0 ? chunks[i - 1].text : null;
      // Future words can leak into the tail. Only look ahead within this paragraph.
      const nextText = chunks[i + 1]?.partIndex > 0 ? chunks[i + 1].text : null;
      const continuity = selectContinuityContext(priorRecords, previousChunkText);

      const keyFor = (nextText) => crypto
        .createHash('sha256')
        .update(
          JSON.stringify({
            voiceId,
            modelId,
            outputFormat,
            voiceSettings: briefing.voiceSettings,
            text: chunk.text,
            previousChunkText: previousChunkText ? previousChunkText.slice(-1000) : null,
            nextText: nextText ? nextText.slice(0, 1000) : null,
          })
        )
        .digest('hex');

      const chunkKey = keyFor(nextText);
      const pad = String(i).padStart(3, '0');
      const mp3Path = path.join(workDir, `chunk-${pad}.mp3`);
      const metaPath = path.join(workDir, `chunk-${pad}.meta.json`);

      let meta = null;
      let legacy = false;
      if (fs.existsSync(mp3Path) && fs.existsSync(metaPath) && fs.statSync(mp3Path).size > 0) {
        try {
          const candidate = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
          if (candidate?.chunkKey === chunkKey) {
            meta = candidate;
          } else if (candidate && !candidate.words && candidate.chunkKey === keyFor(chunks[i + 1]?.text)) {
            legacy = true;
          }
        } catch {
          meta = null;
        }
      }

      if (legacy || (meta && !meta.words)) {
        throw new Error(`Old cached chunk ${i + 1} lacks word timings. Keep the paid recording for review. A fresh work directory requires new credits.`);
      }
      let fromCache = false;
      if (meta) {
        fromCache = true;
        cachedChunksCount += 1;
      } else {
        if (cacheOnly) throw new Error(`No matching cache for chunk ${i + 1}. --cache-only prevents any synthesis.`);
        apiKey ??= resolveApiKey(config, { mockAuth, apiBaseUrl });
        const synth = await synthesizeChunk({
          apiBaseUrl,
          apiKey,
          voiceId,
          modelId,
          outputFormat,
          voiceSettings: briefing.voiceSettings,
          text: chunk.text,
          previousRequestIds: continuity.previousRequestIds,
          previousText: continuity.previousText,
          nextText,
        });

        creditsThisRun += synth.characterCost ?? 0;
        totalCredits += synth.characterCost ?? 0;
        if (synth.characterCost === null) missingCostHeaderChunks++;
        fs.writeFileSync(mp3Path, synth.audioBuffer);
        const rawProbe = ffprobeJson(mp3Path);
        const rawDurationSec = Number.parseFloat(rawProbe?.format?.duration ?? '0');
        if (!Number.isFinite(rawDurationSec) || rawDurationSec <= 0) {
          throw new Error(`Synthesized chunk ${i + 1} has invalid duration.`);
        }

        const alignmentCheck = evaluateAlignment(chunk.text, synth.alignment, rawDurationSec);
        meta = {
          index: i,
          sectionIndex: chunk.sectionIndex,
          sectionTitle: chunk.sectionTitle,
          chunkKey,
          chars: chunk.text.length,
          requestId: synth.requestId,
          synthesizedAtMs: Date.now(),
          characterCost: synth.characterCost,
          rawDurationSec,
          alignmentCheck,
          words: wordBounds(chunk.text, synth.alignment),
        };
        fs.writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
      }

      if (!meta.requestId && chunks.length > 1) {
        verificationWarnings.push(`Chunk ${i + 1}: ElevenLabs omitted request-id header; next chunk falls back to previous_text.`);
      }

      priorRecords.push({
        requestId: meta.requestId ?? null,
        synthesizedAtMs: Number.isFinite(meta.synthesizedAtMs) ? meta.synthesizedAtMs : null,
      });

      if (fromCache) {
        if (Number.isFinite(meta.characterCost)) totalCredits += meta.characterCost;
        else missingCostHeaderChunks++;
      }

      if (meta.alignmentCheck?.warnings?.length) {
        for (const w of meta.alignmentCheck.warnings) {
          verificationWarnings.push(`Chunk ${i + 1}: ${w}`);
        }
      }

      chunkResults.push({
        index: i,
        chars: chunk.text.length,
      });

      try {
        const pcm = decodeChunk(mp3Path);
        const clip = inspectChunk(pcm, meta.words, {
          checkStart: i > 0,
          checkEnd: i + 1 < chunks.length,
          beforeMs: chunk.pauseBeforeMs,
          afterMs: chunks[i + 1]?.pauseBeforeMs,
        });
        // One gain per recording. Only the assembled programme goes through
        // the two-pass master, so a compressor never resets at a boundary.
        const measured = loudness(clip.pcm, briefing.targetLufs);
        levelChunk(clip, briefing.targetLufs - measured.inputI);
        if (previousClip) {
          const { seam, bridge } = makeJoin(previousClip, clip, chunk, cursor);
          seams.push(seam);
          fs.appendFileSync(track, bridge);
          cursor += bridge.length;
        }
        const start = cursor;
        fs.appendFileSync(track, clip.pcm);
        cursor += clip.pcm.length;
        Object.assign(chunkResults[i], {
          start,
          end: cursor,
          durationSec: clip.pcm.length / RATE,
          measuredLufs: measured.inputI,
        });
        previousClip = clip;
      } catch (err) {
        throw new Error(`Review chunk ${i + 1} (${path.basename(mp3Path)}, chapter ${chunk.sectionIndex + 1}, paragraph ${chunk.paragraphIndex + 1}, part ${chunk.partIndex + 1}): ${err.message}. Listen to the source before replacing it. No automatic resynthesis.`);
      }
    }

    verificationWarnings.push(...detectSpeechRateOutliers(chunkResults));
    const chapters = chunks.filter(c => c.isChapterStart).map(c => ({
      title: c.sectionTitle,
      startMs: Math.round(chunkResults[c.index].start * 1000 / RATE),
    }));
    const totalDurationMs = Math.round(cursor * 1000 / RATE);
    for (let i = 0; i < chapters.length; i++) {
      chapters[i].endMs = chapters[i + 1]?.startMs ?? totalDurationMs;
    }

    const commentText =
      missingCostHeaderChunks === 0
        ? `Voice ${voiceId}, model ${modelId}, ${totalCredits} credits`
        : `Voice ${voiceId}, model ${modelId}`;

    const ffmetadataText = buildFfmetadata({
      title: briefing.title,
      date: dateStamp,
      comment: commentText,
      chapters,
    });
    const ffmetadataPath = path.join(workDir, 'ffmetadata.txt');
    fs.writeFileSync(ffmetadataPath, ffmetadataText);

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    const tempOutputPath = path.join(workDir, 'assembled.mp3');

    const normalizationType = masterTrack(track, ffmetadataPath, tempOutputPath, briefing.targetLufs);
    const audit = verifyEncoded({
      output: tempOutputPath, track, decoded, chunks: chunkResults, seams, totalSamples: cursor, target: briefing.targetLufs,
    });

    // Check the embedded timeline as well as the gapless decoded length.
    const finalProbe = ffprobeJson(tempOutputPath);
    const finalDurationSec = Number.parseFloat(finalProbe?.format?.duration ?? '0');
    const expectedDurationSec = totalDurationMs / 1000;
    const durationDiffSec = Math.abs(finalDurationSec - expectedDurationSec);
    const durationToleranceSec = 0.08; // Up to a few MP3 frames of container padding.
    if (!Number.isFinite(finalDurationSec) || durationDiffSec > durationToleranceSec) {
      throw new Error(
        `Final MP3 duration mismatch: got ${finalDurationSec.toFixed(2)}s, expected ${expectedDurationSec.toFixed(2)}s.`
      );
    }

    const probedChapters = Array.isArray(finalProbe?.chapters) ? finalProbe.chapters : [];
    if (probedChapters.length !== briefing.sections.length) {
      throw new Error(
        `Embedded chapter count mismatch: got ${probedChapters.length}, expected ${briefing.sections.length}.`
      );
    }
    for (let i = 0; i < briefing.sections.length; i += 1) {
      const probed = probedChapters[i];
      for (const field of ['start', 'end']) {
        const value = Number(probed?.[field + '_time']) * 1000;
        if (!Number.isFinite(value) || Math.abs(value - chapters[i][field + 'Ms']) > 1) {
          throw new Error(`Embedded chapter ${i + 1} ${field} does not match the edited timeline.`);
        }
      }
      const actualTitle = probedChapters[i]?.tags?.title ?? '';
      if (actualTitle !== briefing.sections[i].title) {
        throw new Error(
          `Embedded chapter ${i + 1} title mismatch: got "${actualTitle}", expected "${briefing.sections[i].title}".`
        );
      }
    }

    // Optional whisper-cli transcript check
    let whisperReport = null;
    if (whisperModel) {
      whisperReport = verifyWhisperTranscript(tempOutputPath, whisperModel, chunks);
      if (whisperReport.warnings.length > 0) {
        verificationWarnings.push(...whisperReport.warnings);
      }
    }

    // Move verified MP3 into final destination
    fs.copyFileSync(tempOutputPath, outputPath);

    if (!keepWorkDir && !cacheOnly) {
      fs.rmSync(workDir, { recursive: true, force: true });
    }

    const fileSizeBytes = fs.statSync(outputPath).size;

    return {
      dryRun: false,
      title: briefing.title,
      outputPath,
      fileUrl: pathToFileURL(outputPath).href,
      fileSizeBytes,
      durationSec: cursor / RATE,
      durationFormatted: formatDuration(cursor / RATE),
      voiceId,
      modelId,
      outputFormat,
      chunkCount: chunks.length,
      cachedChunksCount,
      totalInputChars,
      totalCredits: missingCostHeaderChunks === chunks.length ? null : totalCredits,
      creditsThisRun,
      missingCostHeaderChunks,
      chunkLoudness: chunkResults.map((c) => ({
        index: c.index + 1,
        inputLufs: c.measuredLufs,
        outputLufs: c.outputLufs,
        normalizationType: 'linear',
      })),
      chapters: chapters.map((ch) => ({
        index: ch.index + 1,
        title: ch.title,
        startSec: ch.startMs / 1000,
        startFormatted: formatDuration(ch.startMs / 1000),
        endSec: ch.endMs / 1000,
      })),
      verification: {
        decodeClean: true,
        durationMatched: true,
        chaptersVerified: true,
        normalizationType,
        ...audit,
        whisper: whisperReport,
        warnings: verificationWarnings,
      },
      workDirKept: keepWorkDir || cacheOnly ? workDir : null,
    };
  } catch (err) {
    if (Number.isFinite(err?.characterCost)) {
      creditsThisRun += err.characterCost;
      totalCredits += err.characterCost;
    }
    const detail = sanitizeSecret(err?.message || String(err), apiKey);
    const missingCosts = missingCostHeaderChunks ? 'Some character-cost headers missing. ' : '';
    const wrapped = new Error(
      `${detail}\nPartial progress: ${chunkResults.length}/${chunks.length} chunks completed | credits this run: ${creditsThisRun} (total incl. cached: ${totalCredits}).\n${missingCosts}Work dir preserved: ${workDir}\nInspect without new charges: --cache-only --work-dir "${workDir}"`
    );
    wrapped.partialCreditsThisRun = creditsThisRun;
    wrapped.partialTotalCredits = totalCredits;
    wrapped.completedChunks = chunkResults.length;
    wrapped.totalChunks = chunks.length;
    wrapped.workDir = workDir;
    throw wrapped;
  } finally {
    // The paid source chunks and metadata are sufficient for resume.
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

function parseCliArgs(argv) {
  const args = {
    inputPath: null,
    outputPath: null,
    overwrite: false,
    workDir: null,
    keepWorkDir: false,
    voiceIdOverride: null,
    modelIdOverride: null,
    configPath: DEFAULT_CONFIG_PATH,
    strictScript: false,
    dryRun: false,
    whisperModelOverride: null,
    disableWhisper: false,
    apiBaseUrl: DEFAULT_ELEVENLABS_BASE_URL,
    mockAuth: false,
    json: false,
    checkConfig: false,
    verifySecret: false,
    configure1Password: false,
    opRef: null,
    opAccount: null,
    configureKeychain: false,
    keychainService: null,
    keychainAccount: null,
    setVoiceId: null,
    setWhisperModel: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const flagName = token.includes('=') ? token.slice(0, token.indexOf('=')) : token;
    if (BLOCKED_SECRET_FLAGS.has(flagName)) {
      throw new Error(
        `Refusing ${flagName}: never pass raw API keys on the command line (they leak to shell history and process lists). Configure 1Password (--configure-1password) or macOS Keychain (--configure-keychain) instead.`
      );
    }

    const nextVal = () => {
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for ${flagName}`);
      }
      i += 1;
      return argv[i];
    };

    switch (token) {
      case '--help':
      case '-h':
        args.help = true;
        break;
      case '--input':
      case '-i':
        args.inputPath = nextVal();
        break;
      case '--output':
      case '-o':
        args.outputPath = nextVal();
        break;
      case '--overwrite':
        args.overwrite = true;
        break;
      case '--work-dir':
        args.workDir = nextVal();
        break;
      case '--cache-only':
        args.cacheOnly = true;
        break;
      case '--keep-work-dir':
        args.keepWorkDir = true;
        break;
      case '--voice-id':
        args.voiceIdOverride = nextVal();
        break;
      case '--model-id':
        args.modelIdOverride = nextVal();
        break;
      case '--config':
        args.configPath = nextVal();
        break;
      case '--strict-script':
        args.strictScript = true;
        break;
      case '--dry-run':
        args.dryRun = true;
        break;
      case '--whisper-model':
        args.whisperModelOverride = nextVal();
        break;
      case '--no-whisper':
        args.disableWhisper = true;
        break;
      case '--api-base-url':
        args.apiBaseUrl = nextVal();
        break;
      case '--mock-auth':
        args.mockAuth = true;
        break;
      case '--json':
        args.json = true;
        break;
      case '--check-config':
        args.checkConfig = true;
        break;
      case '--verify-secret':
        args.verifySecret = true;
        break;
      case '--configure-1password':
        args.configure1Password = true;
        break;
      case '--op-ref':
        args.opRef = nextVal();
        break;
      case '--op-account':
        args.opAccount = nextVal();
        break;
      case '--configure-keychain':
        args.configureKeychain = true;
        break;
      case '--keychain-service':
        args.keychainService = nextVal();
        break;
      case '--keychain-account':
        args.keychainAccount = nextVal();
        break;
      case '--set-voice-id':
        args.setVoiceId = nextVal();
        break;
      case '--set-whisper-model':
        args.setWhisperModel = nextVal();
        break;
      default:
        // Never echo any value after "=" in case a user mistyped a secret flag like --apikey=sk_...
        throw new Error(`Unknown argument: ${flagName}`);
    }
  }
  return args;
}

function printHelp() {
  console.log(`Usage:
  generate_briefing.mjs --input <briefing.json> [options]
  generate_briefing.mjs --configure-1password --op-ref "op://<Vault>/<Item>/<Field>" [--op-account <USER_ID>] [--voice-id <id>]
  generate_briefing.mjs --configure-keychain --keychain-service <service> [--keychain-account <account>] [--voice-id <id>]
  generate_briefing.mjs --set-voice-id <id>
  generate_briefing.mjs --check-config [--verify-secret]

Options:
  --input, -i <path>         Briefing JSON file
  --output, -o <path>        Explicit output MP3 path (defaults to ~/Downloads/<slug>-<date>.mp3)
  --overwrite                Overwrite existing output file instead of adding -2, -3 suffix
  --work-dir <path>          Working directory for chunk cache/resume (default in /tmp)
  --keep-work-dir            Keep temp chunk files after completion
  --cache-only               Recheck and keep the cache without synthesis or secret lookup
  --voice-id <id>            ElevenLabs voice ID (overrides saved defaultVoiceId, or saves it with --configure-*)
  --model-id <id>            Override default model (${DEFAULT_MODEL_ID})
  --strict-script            Fail pre-flight if spoken-text lint finds markdown/URLs/code/tables
  --dry-run                  Validate JSON, lint script, and print chunking plan without calling ElevenLabs
  --whisper-model <path>     Optional ggml model path for whisper-cli transcript check
  --no-whisper               Skip configured whisper-cli verification for this run
  --set-voice-id <id>        Save default ElevenLabs voice ID in config
  --set-whisper-model <path> Save (or pass "none" to clear) default whisper-cli model path in config
  --config <path>            Override config file path (default ${DEFAULT_CONFIG_PATH})
  --json                     Print structured JSON summary`);
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));

  if (args.help) {
    printHelp();
    return;
  }

  if (args.configure1Password) {
    if (!args.opRef) {
      throw new Error('--configure-1password requires --op-ref "op://<Vault>/<Item>/<Field>".');
    }
    const existing = loadConfig(args.configPath) ?? {};
    const nextConfig = {
      ...existing,
      secretProvider: '1password',
      opRef: args.opRef,
      opAccount: args.opAccount ?? existing.opAccount ?? null,
      defaultVoiceId: args.voiceIdOverride || existing.defaultVoiceId || null,
      outputDir: existing.outputDir || DEFAULT_OUTPUT_DIR,
      whisperModel: existing.whisperModel ?? null,
    };
    delete nextConfig.keychainService;
    delete nextConfig.keychainAccount;
    saveConfig(nextConfig, args.configPath);
    console.log(`Saved 1Password pointer config to ${args.configPath} (mode 0600).`);
    return;
  }

  if (args.configureKeychain) {
    if (!args.keychainService) {
      throw new Error('--configure-keychain requires --keychain-service <service>.');
    }
    const existing = loadConfig(args.configPath) ?? {};
    const nextConfig = {
      ...existing,
      secretProvider: 'keychain',
      keychainService: args.keychainService,
      keychainAccount: args.keychainAccount ?? os.userInfo().username,
      defaultVoiceId: args.voiceIdOverride || existing.defaultVoiceId || null,
      outputDir: existing.outputDir || DEFAULT_OUTPUT_DIR,
      whisperModel: existing.whisperModel ?? null,
    };
    delete nextConfig.opRef;
    delete nextConfig.opAccount;
    saveConfig(nextConfig, args.configPath);
    console.log(`Saved macOS Keychain pointer config to ${args.configPath} (mode 0600).`);
    return;
  }

  if (args.setVoiceId !== null) {
    const trimmed = args.setVoiceId.trim();
    if (!trimmed) {
      throw new Error('--set-voice-id requires a non-empty ElevenLabs voice ID.');
    }
    const existing = loadConfig(args.configPath) ?? {
      outputDir: DEFAULT_OUTPUT_DIR,
    };
    existing.defaultVoiceId = trimmed;
    saveConfig(existing, args.configPath);
    console.log(`Saved defaultVoiceId=${trimmed} in ${args.configPath}.`);
    return;
  }

  if (args.setWhisperModel !== null) {
    const existing = loadConfig(args.configPath) ?? {
      outputDir: DEFAULT_OUTPUT_DIR,
    };
    const nextVal = args.setWhisperModel.toLowerCase() === 'none' ? null : path.resolve(args.setWhisperModel);
    if (nextVal && !fs.existsSync(nextVal)) {
      throw new Error(`Whisper model file does not exist: ${nextVal}`);
    }
    existing.whisperModel = nextVal;
    saveConfig(existing, args.configPath);
    console.log(nextVal ? `Saved whisperModel=${nextVal} in ${args.configPath}.` : `Cleared whisperModel in ${args.configPath}.`);
    return;
  }

  if (args.checkConfig) {
    const config = loadConfig(args.configPath);
    const report = {
      configPath: args.configPath,
      configPresent: Boolean(config),
      secretProvider: config?.secretProvider ?? null,
      opRef: config?.opRef ?? null,
      opAccount: config?.opAccount ?? null,
      keychainService: config?.keychainService ?? null,
      defaultVoiceId: config?.defaultVoiceId ?? null,
      outputDir: config?.outputDir ?? DEFAULT_OUTPUT_DIR,
      whisperModel: config?.whisperModel ?? null,
      tools: {
        ffmpeg: checkBinaryAvailable('ffmpeg', '-version'),
        ffprobe: checkBinaryAvailable('ffprobe', '-version'),
        op: checkBinaryAvailable('op', '--version'),
        whisperCli: checkBinaryAvailable('whisper-cli', '--help'),
      },
      secretResolved: null,
    };
    if (args.verifySecret) {
      const secret = resolveApiKey(config);
      report.secretResolved = Boolean(secret && secret.length > 0);
    }
    if (args.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`Config: ${report.configPresent ? report.configPath : `not found (${report.configPath})`}`);
      console.log(`Secret provider: ${report.secretProvider ?? 'unconfigured'}`);
      if (report.secretProvider === '1password') {
        console.log(`  opRef: ${report.opRef}`);
        console.log(`  opAccount: ${report.opAccount ?? '(default)'}`);
      } else if (report.secretProvider === 'keychain') {
        console.log(`  keychainService: ${report.keychainService}`);
      }
      console.log(`Default voice: ${report.defaultVoiceId ?? 'unconfigured (run --set-voice-id <id>)'}`);
      console.log(`Output dir: ${report.outputDir}`);
      console.log(
        `Tools: ffmpeg=${report.tools.ffmpeg}, ffprobe=${report.tools.ffprobe}, op=${report.tools.op}, whisper-cli=${report.tools.whisperCli}`
      );
      if (report.secretResolved !== null) {
        console.log(`Secret lookup: ${report.secretResolved ? 'OK (non-empty value retrieved; not printed)' : 'FAILED'}`);
      }
    }
    if (!report.tools.ffmpeg || !report.tools.ffprobe) {
      process.exitCode = 1;
    }
    return;
  }

  if (!args.inputPath) {
    printHelp();
    process.exitCode = 1;
    return;
  }

  const result = await generateBriefing(args);

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (result.dryRun) {
    console.log(`Dry run OK: "${result.title}"`);
    console.log(
      `  Voice: ${result.voiceId ?? 'unconfigured (run --set-voice-id <id> or pass --voice-id)'} | Model: ${result.modelId} | Format: ${result.outputFormat}`
    );
    console.log(`  Output: ${result.outputPath}`);
    console.log(
      `  Credentials: ${result.credentialsConfigured ? result.secretProvider : 'unconfigured (run --configure-1password or --configure-keychain; see references/setup.md)'}`
    );
    console.log(
      `  Chapters: ${result.sectionCount} | Chunks: ${result.chunkCount} | Characters: ${result.totalInputChars} (~${result.estimatedMinutes} min)`
    );
    if (result.lintWarnings.length > 0) {
      console.log('  Spoken-text warnings:');
      for (const w of result.lintWarnings) {
        console.log(`    - ${w.message}`);
      }
    }
    return;
  }

  console.log(`Audio briefing ready: ${result.outputPath}`);
  console.log(`Playable link: ${result.fileUrl}`);
  console.log(`Duration: ${result.durationFormatted} (${result.durationSec.toFixed(2)}s) | Size: ${(result.fileSizeBytes / 1024 / 1024).toFixed(2)} MB`);
  if (result.totalCredits !== null) {
    const caveat =
      result.missingCostHeaderChunks > 0
        ? ` (WARNING: ${result.missingCostHeaderChunks} of ${result.chunkCount} chunks omitted the character-cost header)`
        : '';
    console.log(`Credits (summed from character-cost headers): ${result.totalCredits.toLocaleString('en-US')}${caveat}`);
  } else {
    console.log('Credits: unavailable (no character-cost response headers returned)');
  }
  console.log('Chapters:');
  for (const ch of result.chapters) {
    console.log(`  ${ch.index}. [${ch.startFormatted}] ${ch.title}`);
  }
  console.log(
    `Verification: chunks=${result.chunkCount} (cached=${result.cachedChunksCount}), decode=OK, duration=OK, chapters=${result.chapters.length} OK, encoded joins=${result.verification.seams.length} checked, ${result.verification.loudnessLufs} LUFS`
  );
  for (const join of result.verification.seams) {
    if (join.removedLead || join.removedTail) {
      console.log(`  Removed detached audio at ${join.kind} join ${join.leftChunk} → ${join.rightChunk} (${join.atSec}s, ${join.measuredMs}ms pause).`);
    }
  }
  if (result.verification.warnings.length > 0) {
    console.log('Warnings:');
    for (const w of result.verification.warnings) {
      console.log(`  - ${w}`);
    }
  }
}

function resolveRealPathSafe(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  resolveRealPathSafe(process.argv[1]) === resolveRealPathSafe(fileURLToPath(import.meta.url));

if (isDirectRun) {
  main().catch((err) => {
    console.error(`Error: ${err?.message || String(err)}`);
    process.exitCode = 1;
  });
}
