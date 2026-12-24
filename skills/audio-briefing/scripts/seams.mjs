// All positions are sample offsets in gapless, decoded mono PCM. MP3 frame
// durations and punctuation timestamps are particularly poor edit points.
export const RATE = 44100;
const FRAME = RATE / 100; // 10 ms
export const samples = (ms) => Math.round(ms * RATE / 1000);
export const milliseconds = (count) => Math.round(count * 1000 / RATE * 10) / 10;
const db = (power) => 10 * Math.log10(Math.max(power, 1e-12));
const amplitude = (decibels) => 10 ** (decibels / 20);

// Cache numeric evidence only. Trailing punctuation can cover the entire
// exhale, even when the last spoken character ended much earlier.
export function wordBounds(text, alignment) {
  const chars = alignment?.characters;
  const starts = alignment?.character_start_times_seconds;
  const ends = alignment?.character_end_times_seconds;
  if (![chars, starts, ends].every(Array.isArray) ||
      starts.length !== chars.length || ends.length !== chars.length ||
      !chars.every(c => typeof c === 'string' && c.length > 0) ||
      chars.join('').trim().normalize() !== text.normalize()) {
    return { problem: 'missing or mismatched character alignment' };
  }
  let first = -1;
  let last = -1;
  for (let i = 0; i < chars.length; i++) {
    if (!Number.isFinite(starts[i]) || !Number.isFinite(ends[i]) ||
        starts[i] < 0 || ends[i] < starts[i] ||
        (i && (starts[i] < starts[i - 1] || ends[i] < ends[i - 1]))) {
      return { problem: 'invalid or out-of-order character timestamps' };
    }
    if (/[\p{L}\p{N}\p{M}\p{S}]/u.test(chars[i])) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0 || ends[last] <= starts[first]) return { problem: 'no timed words' };
  return { startSec: starts[first], wordEndSec: ends[last] };
}

function level(pcm, start = 0, end = pcm.length) {
  let power = 0;
  let peak = 0;
  for (let i = start; i < end; i++) {
    power += pcm[i] ** 2;
    peak = Math.max(peak, Math.abs(pcm[i]));
  }
  return { rms: db(power / Math.max(1, end - start)), peak: db(peak ** 2) };
}

function envelope(pcm) {
  const frames = [];
  for (let start = 0; start < pcm.length; start += FRAME) {
    const end = Math.min(start + FRAME, pcm.length);
    frames.push({ start, end, ...level(pcm, start, end) });
  }
  return frames;
}

function active(frame, gate) {
  return frame.rms > gate || frame.peak > gate + 12;
}

// Walk outwards from the first/last timed word. A quiet valley must be
// sustained, and the next sound must be well outside the word. Otherwise a
// soft consonant and an unwanted fragment can look exactly alike.
function findEdge(pcm, frames, gate, anchor, head, maxMargin) {
  const length = pcm.length;
  const direction = head ? -1 : 1;
  const outer = head ? 'start' : 'end';
  const inner = head ? 'end' : 'start';
  const side = head ? 'start' : 'end';
  const outward = (position) => direction * (position - anchor);
  const fail = (why) => {
    throw new Error(`${side} near ${(anchor / RATE).toFixed(3)}s: ${why}`);
  };
  let index = Math.min(frames.length - 1, Math.floor(anchor / FRAME));
  // Find evidence of the word itself, before looking for anything to trim.
  while (frames[index] && !active(frames[index], gate)) index -= direction;
  if (!frames[index] || outward(frames[index][outer]) < -samples(130)) {
    // A leading timestamp at zero often includes a little encoder padding.
    index = Math.min(frames.length - 1, Math.floor(anchor / FRAME));
    while (frames[index] && !active(frames[index], gate)) index += direction;
    if (!frames[index] || outward(frames[index][inner]) > samples(130)) {
      fail('no speech near the aligned word, possible truncation');
    }
  }

  let speech = frames[index][outer];
  let detached = false;
  let loudExtension = false;
  for (index += direction; frames[index]; index += direction) {
    const frame = frames[index];
    if (!active(frame, gate)) continue;
    if (direction * (frame[inner] - speech) >= 2 * FRAME) {
      if (outward(frame[inner]) < samples(80)) fail('ambiguous sound beside the word');
      detached = true;
      break;
    }
    speech = frame[outer];
    if (outward(speech) > samples(80) && frame.rms > gate + 21) loudExtension = true;
  }
  // A soft exhale can be continuous with the word. Keep it whole when it
  // tails off cleanly. Only remove the burst *after* the quiet valley.
  const softExtension = outward(speech) > samples(180);
  if (softExtension && (loudExtension || outward(speech) > samples(500))) {
    fail('unseparated audio extends past the word timing');
  }
  const available = head ? speech : length - speech;
  if (available < FRAME) fail('hot edge or cut through speech, no quiet margin');
  // Padding can hide a square cutoff. Look back into the last active
  // frame at finer resolution, even when the file ends in ample silence.
  const step = samples(2);
  for (let i = 0; i < FRAME; i += step) {
    const edge = speech - direction * i;
    const start = head ? edge : edge - step;
    const { rms } = level(pcm, start, start + step);
    if (rms > gate + 23) fail('abrupt high-level edge beside padding');
    if (rms > gate + 5) break;
  }

  const boundary = frames[index]?.[inner] ?? (head ? 0 : length);
  const margin = Math.min(maxMargin, direction * (boundary - speech));
  // Keep the whole timed span even if its edge falls in silence.
  const edit = direction * Math.max(direction * anchor, direction * speech + margin);
  return { speech, edit, detached, softExtension };
}

export function inspectChunk(pcm, bounds, { checkStart = true, checkEnd = true, beforeMs = 60, afterMs = 60 } = {}) {
  const margin = ms => Math.min(3 * FRAME, Math.floor(samples(ms) / 2));
  const start = Math.floor(bounds?.startSec * RATE);
  const end = Math.ceil(bounds?.wordEndSec * RATE);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 ||
      end <= start || end > pcm.length + 1) {
    throw new Error(bounds?.problem || 'word alignment missing or outside decoded audio, possible truncation');
  }
  const frames = envelope(pcm);
  const levels = frames.filter(f => f.end > start && f.start < end).map(f => f.rms).sort((a, b) => a - b);
  const reference = levels[Math.floor(levels.length * 0.9)];
  if (!Number.isFinite(reference) || reference < -58) throw new Error('no reliable speech level');
  const gate = Math.max(-78, reference - 33);
  const head = checkStart ? findEdge(pcm, frames, gate, start, true, margin(beforeMs)) : { edit: 0, speech: 0 };
  const tail = checkEnd ? findEdge(pcm, frames, gate, end, false, margin(afterMs)) : { edit: pcm.length, speech: pcm.length };
  if (head.speech >= tail.speech) throw new Error('word boundaries overlap');
  for (const [edge, enabled] of [[head, checkStart], [tail, checkEnd]]) {
    if (!enabled) continue;
    const region = pcm.subarray(Math.max(head.edit, edge.speech - samples(150)), Math.min(tail.edit, edge.speech + samples(150)));
    let rail = 0;
    for (const sample of region) {
      rail = Math.abs(sample) >= 0.999 ? rail + 1 : 0;
      if (rail >= 3 || Math.abs(sample) > 1.05) throw new Error(`clipping near ${(edge.speech / RATE).toFixed(3)}s`);
    }
  }
  return {
    pcm: pcm.subarray(head.edit, tail.edit),
    lead: head.speech - head.edit,
    trail: tail.edit - tail.speech,
    fadeIn: Math.min(head.speech, start) - head.edit,
    fadeOut: tail.edit - Math.max(tail.speech, end),
    headTrim: head.edit,
    tailTrim: pcm.length - tail.edit,
    softLead: Boolean(head.softExtension),
    softTail: Boolean(tail.softExtension),
    removedLead: Boolean(head.detached),
    removedTail: Boolean(tail.detached),
    gate,
  };
}

// Reuse only quiet samples. Mirror the ends to avoid wrap clicks, limit the
// floor to -62 dBFS and blend the two rooms, never the two spoken phrases.
// Truly silent inputs get ordinary triangular dither at the final conversion.
function roomTone(quiet) {
  const gain = Math.min(1, amplitude(-62 - level(quiet).rms));
  return (i) => {
    const j = i % (2 * quiet.length);
    return quiet[j < quiet.length ? j : 2 * quiet.length - j - 1] * gain;
  };
}

export function levelChunk(clip, gainDb) {
  const gain = amplitude(gainDb);
  for (let i = 0; i < clip.pcm.length; i++) clip.pcm[i] *= gain;
  // The fades end before the first active frame and start after the last.
  for (const [margin, head] of [[clip.fadeIn, true], [clip.fadeOut, false]]) {
    const span = Math.min(FRAME, margin);
    for (let i = 0; i < span; i++) {
      clip.pcm[head ? i : clip.pcm.length - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / span);
    }
  }
  clip.gate += gainDb;
}

export function makeJoin(left, right, chunk, cursor) {
  if (left.softTail && right.softLead) throw new Error('possible double breath, inspect both recordings');
  const target = samples(chunk.pauseBeforeMs);
  const gap = target - left.trail - right.lead;
  if (gap < 0) throw new Error('pause too short to keep both words intact, increase the pause or rewrite this break');
  const bridge = new Float32Array(gap);
  const from = roomTone(left.pcm.subarray(-left.trail));
  const to = roomTone(right.pcm.subarray(0, right.lead));
  for (let i = 0; i < gap; i++) {
    const angle = Math.PI * 0.5 * i / Math.max(1, gap - 1);
    bridge[i] = i === gap - 1 ? to(0) : from(left.trail + i) * Math.cos(angle) + to(gap - i - 1) * Math.sin(angle);
  }
  return {
    bridge,
    seam: {
      kind: chunk.isChapterStart ? 'chapter' : chunk.partIndex ? 'split' : 'paragraph',
      leftChunk: chunk.index,
      rightChunk: chunk.index + 1,
      leftEnd: cursor - left.trail,
      rightStart: cursor + gap + right.lead,
      targetMs: chunk.pauseBeforeMs,
      trailingMs: milliseconds(left.trail),
      leadingMs: milliseconds(right.lead),
      bridgeMs: milliseconds(gap),
      trimmedTailMs: milliseconds(left.tailTrim),
      trimmedLeadMs: milliseconds(right.headTrim),
      removedTail: left.removedTail,
      removedLead: right.removedLead,
      leftGate: left.gate,
      rightGate: right.gate,
    },
  };
}

function correlation(a, b) {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    aa += a[i] ** 2;
    bb += b[i] ** 2;
    ab += a[i] * b[i];
  }
  return ab / Math.sqrt(aa * bb || 1);
}

// A copied piece of speech or a doubled breath on the protected side of
// both anchors must be reviewed, even if the pause itself is perfect.
function repeatedEdge(left, right) {
  // Duplicates can start between envelope frames. Screen offsets on a
  // sparse sample, then confirm on the actual waveform.
  for (let size = samples(20); size <= Math.min(left.length, right.length, samples(250)); size++) {
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < size; i += Math.floor(size / 48)) {
      const a = left[left.length - size + i];
      const b = right[i];
      aa += a * a;
      bb += b * b;
      ab += a * b;
    }
    if (ab > 0.85 * Math.sqrt(aa * bb) &&
        correlation(left.subarray(-size), right.subarray(0, size)) > 0.95) return true;
  }
  return false;
}

export const AUDIT_WING = samples(800);

// Read the *encoded* waveform independently. Compare its two speech wings
// to the retained PCM, then locate both audible edges and inspect the entire
// gap, including both transitions. An intact file can still contain a cut.
export function auditSeam(seam, original, encoded, offset) {
  const a = seam.leftEnd - offset;
  const b = seam.rightStart - offset;
  if (original.length !== encoded.length || a < FRAME || b + FRAME > encoded.length) {
    throw new Error('missing audio in verification window');
  }
  const left = encoded.subarray(0, a);
  const right = encoded.subarray(b);
  if (repeatedEdge(left, right)) throw new Error('possible repeated speech or double breath across pause');
  function checkWing(source, decoded, gate, head) {
    const sourceDb = level(source).rms;
    const { rms, peak } = level(decoded);
    if (peak >= 0 || !Number.isFinite(rms)) throw new Error('clipped or invalid speech');
    if (Math.abs(rms - sourceDb) > 8 || correlation(source, decoded) < 0.85) {
      throw new Error('speech changed or shifted during mastering or encoding');
    }
    const threshold = gate + rms - sourceDb;
    let quiet = 0;
    for (let i = 0; i + FRAME <= decoded.length; i += FRAME) {
      const start = head ? i : decoded.length - i - FRAME;
      const after = level(decoded, start, start + FRAME);
      const before = level(source, start, start + FRAME);
      if (before.rms > gate + 4 && Math.abs(after.rms - before.rms - rms + sourceDb) > 10) {
        throw new Error('speech dropout or level jump beside pause');
      }
      if (i === quiet && !active(after, threshold)) quiet += FRAME;
    }
    return { threshold, quiet, rms };
  }
  const tail = checkWing(original.subarray(0, a), left, seam.leftGate, false);
  const head = checkWing(original.subarray(b), right, seam.rightGate, true);
  if (Math.abs(tail.rms - head.rms) > 12) throw new Error('large level change across pause');

  let silence = 0;
  let first = a - tail.quiet;
  let last = b + head.quiet;
  for (let i = a; i < b; i += FRAME) {
    const end = Math.min(i + FRAME, b);
    const frame = level(encoded, i, end);
    const threshold = i - a < b - end ? tail.threshold : head.threshold;
    if (active(frame, Math.min(-45, threshold + 3))) {
      // Allow sub-frame changes in release/attack due to MP3 pre-echo.
      if (i === a && frame.peak < -38) first = end;
      else if (end === b && frame.peak < -38) last = i;
      else throw new Error(`unexpected sound in pause at ${((offset + i) / RATE).toFixed(3)}s`);
    }
    silence = frame.peak < -110 ? silence + end - i : 0;
    if (silence >= 5 * FRAME) throw new Error('digital silence dropout in pause');
  }
  const measuredMs = milliseconds(last - first);
  if (Math.abs(measuredMs - seam.targetMs) > 20 || tail.quiet > FRAME || head.quiet > FRAME) {
    throw new Error(`measured pause ${measuredMs}ms, expected ${seam.targetMs}ms`);
  }
  return { ...seam, measuredMs, atSec: Number((seam.leftEnd / RATE).toFixed(3)) };
}
