import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { freshAnswer, reviewOrder, routes } from './model.mjs';

const a = { id: 'A', label: 'List', image: 'shots/q1-a.png', artboardId: 'rows' };
const b = { id: 'B', label: 'Grid', image: 'shots/q1-b.png' };
const screen = (id, ...options) => ({ id, title: id, options: options.length ? options : [a] });
const write = (dir, file, data) => {
  const name = path.join(dir, file);
  fs.writeFileSync(name, JSON.stringify(data));
  return name;
};
const state = async (s) => (await fetch(s.base + '/api/state?token=' + s.token)).json();
const send = (s, endpoint, body) => fetch(s.base + '/api/' + endpoint, {
  method: 'POST', headers: { 'X-Review-Token': s.token }, body: JSON.stringify(body),
});

function submission(questions) {
  return {
    deck: 'First',
    submittedAt: new Date().toISOString(),
    answers: questions.map((q) => ({
      ...freshAnswer(q), seen: true, decision: 'approved', pick: q.options.length > 1 ? 'B' : null,
    })),
    review: { currentId: questions[0].id, feedback: [], outcome: 'approved' },
  };
}

// A submission written before image fingerprints were introduced.
export function revisionFixture(dir) {
  const questions = [
    screen('Welcome'), screen('Address'), screen('Layout', a, b), screen('Payment'), screen('Receipt', a, b),
  ];
  write(dir, 'first.json', { title: 'First', questions });
  const old = submission(questions);
  const pin = { id: 'p', kind: 'comment', scope: 'point', optionId: 'A', x: 0.3, y: 0.7, text: 'Spacing' };
  old.answers[1].feedback = [pin, { id: 't', kind: 'comment', scope: 'transition', to: 'Layout', text: 'Next?' }];
  old.answers[4].feedback = [pin];
  old.review.feedback = [{ id: 'f', kind: 'comment', scope: 'flow', text: 'Whole journey' }];
  write(dir, 'first.answers.json', old);
  return write(dir, 'second.json', {
    title: 'Second', previousRound: 'first.json',
    questions: [questions[0], screen('Address', { ...a, image: 'shots/q1-c.png' }),
      questions[2], screen('Delivery'), questions[3], screen('Receipt', { ...b, id: 'only' })],
  });
}

export async function testRounds(start, dir) {
  const questions = Array.from({ length: 70 }, (_, i) => screen('step-' + i));
  write(dir, 'old.json', { title: 'First', questions });
  const old = submission(questions);
  write(dir, 'old.answers.json', old);
  fs.copyFileSync(path.join(dir, a.image), path.join(dir, 'copy.png'));
  const file = write(dir, 'new.json', {
    title: 'Next', previousRound: 'old.json',
    questions: Array.from({ length: 81 }, (_, i) => screen('step-' + i,
      { ...a, image: i < 40 || i >= 70 ? 'copy.png' : b.image })),
  });
  let s = await start(file);
  try {
    const { deck, answers, review } = await state(s);
    assert.equal(answers.filter((x) => x.carried && !x.seen && x.pick === null && x.decision === 'approved').length, 40);
    assert.equal(deck.questions.filter((q) => q.revision === 'changed' && q.options[0].previous).length, 30);
    assert.equal(deck.questions.filter((q) => q.revision === 'new').length, 11);
    assert.equal(review.currentId, 'step-40');
    assert.equal(reviewOrder(routes(deck.questions), new Map(answers.map((x) => [x.id, x])), false).length, 41);
    const changed = answers[40];
    Object.assign(changed, { carried: true, decision: 'approved' });
    assert.equal((await send(s, 'progress', { answers, review })).status, 400);
    answers[40] = freshAnswer(deck.questions[40]);
    review.outcome = 'approved';
    assert.equal((await send(s, 'submit', { answers, review })).status, 400);
    for (const x of answers) if (!x.carried) x.seen = true;
    assert.equal((await send(s, 'submit', { answers, review })).status, 200);
    const result = JSON.parse((await s.exitPromise).stdout);
    assert.equal(result.review.acknowledgeUnseen, false);
    assert.ok(result.frames['step-0'].A);
    assert.ok(result.answers[0].carried);
  } finally {
    s.child.kill();
  }

  // Overwriting an old file under the same id and path cannot transfer the decision.
  fs.copyFileSync(path.join(dir, b.image), path.join(dir, 'copy.png'));
  await assert.rejects(start(file), /Frames changed/);
  s = await start(write(dir, 'third.json', {
    title: 'Again', previousRound: 'new.json', questions: [screen('step-0', { ...a, image: 'copy.png' })],
  }));
  try {
    const result = await state(s);
    assert.equal(result.answers[0].decision, 'pending');
    assert.equal(result.deck.questions[0].revision, 'changed');
    assert.equal(result.deck.questions[0].options[0].previous, null);
  } finally {
    s.child.kill();
  }

  const mixed = [screen('Done'), screen('Seen'), screen('Flag'), screen('Request'),
    screen('Scale'), screen('More'), screen('New choice', a, b), screen('Rejected', a, b)];
  write(dir, 'mixed.json', { title: 'First', questions: mixed });
  const prior = submission(mixed);
  prior.review.outcome = 'feedback';
  prior.answers[1].decision = 'pending';
  prior.answers[2].flagged = true;
  prior.answers[3].note = 'Change this';
  prior.answers[3].decision = 'approve-with-changes';
  Object.assign(prior.answers[7], { pick: null, decision: 'rejected' });
  write(dir, 'mixed.answers.json', prior);
  const revision = write(dir, 'mixed-next.json', {
    title: 'Next', previousRound: 'mixed.json', questions: [...mixed.slice(0, 4),
      screen('Scale', { ...a, scale: 2 }), screen('More', a, b),
      screen('New choice', { ...a, image: 'shots/q1-c.png' }, b), mixed[7]],
  });
  s = await start(revision);
  try {
    const result = await state(s);
    assert.deepEqual(result.answers.filter((x) => x.carried).map((x) => x.id), ['Done']);
    assert.equal(result.answers[2].flagged, true);
    assert.equal(result.deck.questions[3].history[0].text, 'Change this');
    assert.equal(result.review.currentId, 'Seen');
  } finally {
    s.child.kill();
  }
  write(dir, 'mixed.answers.json', { ...prior, submittedAt: null });
  await assert.rejects(start(revision), /submitted review/);

  // Legacy comparison-only submissions and branch headings can still be
  // linked. With nothing left to review, the full list stays available.
  const legacy = [screen('Start', a, b), screen('Child', a, b)];
  write(dir, 'choices.json', { title: 'First', questions: legacy });
  write(dir, 'choices.answers.json', {
    submittedAt: new Date().toISOString(),
    answers: legacy.map((q) => ({ id: q.id, pick: 'B', note: '' })),
  });
  legacy[0].branches = [{ label: 'Options', steps: ['Child'] }];
  s = await start(write(dir, 'choices-next.json', {
    title: 'Next', previousRound: 'choices.json', questions: legacy,
  }));
  try {
    const { review, answers } = await state(s);
    assert.equal(review.fullFlow, true);
    assert.ok(answers.every((x) => x.carried && x.pick === 'B'));
    assert.equal((await send(s, 'progress', { review, answers })).status, 200);
  } finally {
    s.child.kill();
  }

  const next = revisionFixture(dir);
  s = await start(next);
  try {
    const { deck, answers, review } = await state(s);
    assert.equal(answers[2].pick, 'B');
    assert.equal(answers[5].pick, 'only');
    assert.equal(deck.questions[1].history[0].artboardId, 'rows');
    assert.equal(deck.questions[1].history[1].to, 'Layout');
    assert.equal(deck.questions[5].history[0].optionId, 'A');
    assert.deepEqual(answers[1].feedback, []);
    assert.deepEqual(review.feedback, []);
    const cleared = freshAnswer(deck.questions[0]);
    answers[0] = cleared;
    review.draft = { id: 'draft', screenId: 'Address', kind: 'comment', text: 'Still typing', scope: 'screen' };
    assert.equal((await send(s, 'progress', { answers, review })).status, 200);
    s.child.kill();
    await s.exitPromise;
    s = await start(next);
    const restored = await state(s);
    assert.deepEqual(restored.review, review);
    assert.deepEqual(restored.answers[0], cleared);
    delete review.draft;
    review.outcome = 'feedback';
    assert.equal((await send(s, 'submit', { answers, review })).status, 200);
    const doc = JSON.parse((await s.exitPromise).stdout);
    assert.equal(doc.history.length, 4);
    assert.equal(doc.history[0].scope, 'flow');
    s = await start(write(dir, 'fourth.json', {
      title: 'Last', previousRound: 'second.json', questions: [screen('Welcome'), screen('Address'), screen('Layout', a, b)],
    }));
    const last = await state(s);
    assert.equal(last.answers[0].decision, 'pending');
    assert.ok(last.answers[2].carried);
    assert.equal(last.deck.questions[1].history.length, 2);
    assert.equal(last.deck.flowHistory.length, 1);
  } finally {
    s.child.kill();
  }
}
