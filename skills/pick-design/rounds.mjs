// Server only. Link one explicit, submitted deck. Never scan a directory for a likely parent.
import fs from 'node:fs';
import { changes, freshAnswer, validateReview } from './model.mjs';

export function frameSnapshot(questions) {
  return Object.fromEntries(questions.map((q) => [
    q.id, Object.fromEntries(q.options.map((o) => [o.id, o.frameId])),
  ]));
}

export function sameFrames(saved, questions) {
  return Object.keys(saved).length === questions.length && questions.every((q) =>
    Object.hasOwn(saved, q.id) && Object.keys(saved[q.id]).length === q.options.length &&
    q.options.every((o) => saved[q.id][o.id] === o.frameId));
}

function submission(source) {
  const doc = JSON.parse(fs.readFileSync(source.answersPath, 'utf8'));
  if (typeof doc.submittedAt !== 'string' || !Number.isFinite(Date.parse(doc.submittedAt)) ||
      doc.review?.draft || (doc.deck !== undefined && doc.deck !== source.deck.title))
    throw new Error('Expected a submitted review for the previous deck.');
  if (doc.review) {
    if (!['approved', 'approve-with-changes', 'feedback', 'revise'].includes(doc.review.outcome))
      throw new Error('Missing previous review outcome.');
    // Validate the explicit screen decisions as recorded. Do not re-apply a blanket
    // approval or require a link to the grandparent to validate this submission.
    const answers = doc.answers.map(({ carried, ...a }) => a);
    const saved = validateReview({ answers, review: doc.review }, source.graph);
    doc.answers = saved.answers;
    doc.review = saved.review;
  } else {
    // Legacy submissions recorded a pick and an optional note, without a review.
    const seen = new Set();
    doc.answers = doc.answers.map((a) => {
      const q = source.graph.byId.get(a.id);
      if (!q || seen.has(a.id)) throw new Error('Invalid previous answers.');
      seen.add(a.id);
      return freshAnswer(q, a);
    });
  }
  return doc;
}

// Keep historical feedback read-only and separate from this round's requests.
// Its original option, destination and coordinates still matter after a flow changes.
function feedbackHistory(doc, graph) {
  const history = [...(doc.history ?? [])];
  for (const f of doc.review?.feedback ?? []) history.push({ ...f, submittedAt: doc.submittedAt });
  for (const a of doc.answers) {
    const q = graph.byId.get(a.id);
    const add = (f) => {
      const item = { ...f, screenId: q.id, submittedAt: doc.submittedAt };
      if (f.to) item.toTitle = graph.byId.get(f.to).title;
      if (f.optionId) {
        const option = q.options.find((o) => o.id === f.optionId);
        item.optionLabel = option.label;
        item.frameId = option.frameId;
        item.onWinner = q.options.length === 1 || a.pick === option.id;
      }
      history.push(item);
    };
    if (a.note.trim()) add({ scope: 'screen', kind: 'comment', text: a.note });
    a.feedback.forEach(add);
    for (const text of q.previousFeedback) {
      if (!history.some((f) => f.screenId === q.id && f.text === text))
        add({ scope: 'screen', kind: 'comment', text });
    }
  }
  return history;
}

export function linkRound(current, source) {
  if (fs.realpathSync(current.deckAbsPath) === fs.realpathSync(source.deckAbsPath) ||
      current.answersPath === source.answersPath)
    throw new Error('Each round needs its own filename.');
  const doc = submission(source);
  // A replacement at the old path is not the design the user saw. Modern
  // submissions record the exact bytes. Older ones need intact source exports.
  for (const q of source.deck.questions) {
    for (const o of q.options) {
      const file = source.imageMap.get(o.imageKey);
      const original = doc.frames ? doc.frames[q.id]?.[o.id] :
        Math.floor(file.mtimeMs) <= Date.parse(doc.submittedAt) ? o.frameId : null;
      if (original !== o.frameId) {
        console.error('Previous image no longer matches its submission: ' + q.id + '/' + o.id);
        o.frameId = original;
        o.unavailable = true;
      }
    }
  }
  const answers = new Map(doc.answers.map((a) => [a.id, a]));
  const { deck, imageMap } = current;
  deck.linked = true;
  const history = feedbackHistory(doc, source.graph);
  deck.flowHistory = history.filter((f) => f.scope === 'flow');
  current.history = history;
  const seeds = new Map();
  for (const q of deck.questions) {
    const old = source.graph.byId.get(q.id);
    const a = answers.get(q.id);
    const seed = freshAnswer(q);
    seeds.set(q.id, seed);
    q.history = history.filter((f) => f.screenId === q.id);
    q.previousFeedback = q.previousFeedback.filter((t) => !q.history.some((f) => f.text === t));
    if (!old) {
      q.revision = 'new';
      q.changed = true;
      continue;
    }
    seed.flagged = !!a?.flagged;
    const winner = old.options.length === 1 ? old.options[0] : old.options.find((o) => o.id === a?.pick);
    const approved = winner && a?.decision.startsWith('approve');
    const single = q.options.length === 1;
    const match = (o) => old.options.find((x) => x.id === o.id);
    // Collapsing to just the winner is normal. A new alternative, even beside
    // an unchanged winner, is a new decision.
    const same = single && winner ? q.options[0].frameId === winner.frameId :
      q.options.length === old.options.length && q.options.every((o) => match(o)?.frameId === o.frameId);
    q.changed ||= !same;
    if (!q.changed && winner && a?.pick) seed.pick = single ? q.options[0].id : a.pick;
    if (!q.changed && a?.decision === 'approved' && !a.flagged && !changes(a)) {
      q.revision = 'approved';
      q.previousPick = seed.pick;
      Object.assign(seed, { decision: 'approved', carried: true });
      continue;
    }
    q.revision = q.changed ? (approved ? 'changed' : 'updated') : 'open';
    if (q.changed) {
      for (const o of q.options) {
        const original = (single && winner) || match(o) || winner;
        if (!original || original.unavailable || original.frameId === o.frameId || o.previous) continue;
        const { imageKey, frameId, scale, width, height } = original;
        const key = 'original-' + imageKey;
        imageMap.set(key, source.imageMap.get(imageKey));
        o.previous = { imageKey: key, frameId, scale, width, height };
      }
    }
  }
  return seeds;
}
