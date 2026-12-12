// Shared by the local server and the review page. Only the deck defines navigation.
export function routes(questions) {
  const ids = new Set(questions.map((q) => q.id));
  const parent = new Map();
  for (const q of questions) {
    if (!Array.isArray(q.branches)) throw new Error('Expected a branches array on ' + q.id);
    for (const b of q.branches) {
      if (
        !b ||
        typeof b.label !== 'string' ||
        !b.label.trim() ||
        !Array.isArray(b.steps) ||
        !b.steps.length
      ) {
        throw new Error('A branch needs a label and an ordered list of steps on ' + q.id);
      }
      for (const id of b.steps) {
        if (!ids.has(id) || parent.has(id)) throw new Error('Unknown or repeated branch step ' + id);
        parent.set(id, { fork: q.id, branch: b });
      }
    }
  }
  const main = questions.map((q) => q.id).filter((id) => !parent.has(id));
  const byId = new Map(questions.map((q) => [q.id, q]));
  const order = [];
  const edges = new Map();
  function visit(path, fork = null, depth = 0) {
    path.forEach((id, i) => {
      const q = byId.get(id);
      const next = path[i + 1] ?? fork;
      order.push(id);
      edges.set(id, {
        next,
        back: path[i - 1] ?? fork,
        depth,
        returning: !!fork && i === path.length - 1,
        targets: [next, ...q.branches.map((b) => b.steps[0])].filter(Boolean),
        ...parent.get(id),
      });
      for (const branch of q.branches) visit(branch.steps, id, depth + 1);
    });
  }
  visit(main);
  if (order.length !== questions.length) throw new Error('Branch cycle in the deck.');
  return { main, order, edges, byId };
}

export function freshAnswer(q, old = {}) {
  const pick = q.options.some((o) => o.id === old.pick) ? old.pick : null;
  const note = typeof old.note === 'string' ? old.note : '';
  return {
    id: q.id,
    pick,
    note,
    seen: !!(pick || note),
    flagged: false,
    feedback: [],
    decision: note ? (pick ? 'approve-with-changes' : 'revise') : pick ? 'approved' : 'pending',
  };
}

export function changes(a) {
  return !!a.note.trim() || a.feedback.some((f) => f.kind === 'request');
}

export function approvalIssues(answers, graph) {
  return answers.filter(
    (a) =>
      a.flagged ||
      a.decision === 'revise' ||
      a.decision === 'rejected' ||
      (graph.byId.get(a.id).options.length > 1 && !a.pick)
  );
}

function check(ok, reason) {
  if (!ok) throw new Error(reason);
}

function textField(s, optional = false) {
  return typeof s === 'string' && s.length <= 20000 && (optional || s.trim().length > 0);
}

function feedbackItem(f, q, graph, draft = false) {
  check(
    f && textField(f.id) && ['request', 'comment'].includes(f.kind) && textField(f.text, draft),
    'Invalid feedback.'
  );
  const item = { id: f.id, kind: f.kind, scope: f.scope, text: f.text };
  if (!q) {
    check(f.scope === 'flow', 'Expected flow feedback.');
  } else if (['option', 'point'].includes(f.scope)) {
    const option = q.options.find((o) => o.id === f.optionId);
    check(option, 'Invalid feedback option.');
    item.optionId = option.id;
    if (option.artboardId) item.artboardId = option.artboardId;
    if (f.scope === 'point') {
      check(
        [f.x, f.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
        'Invalid pin position.'
      );
      item.x = f.x;
      item.y = f.y;
    }
  } else if (f.scope === 'transition') {
    check(graph.edges.get(q.id).targets.includes(f.to), 'Invalid transition.');
    item.to = f.to;
  } else {
    check(f.scope === 'screen', 'Invalid feedback scope.');
  }
  return item;
}

export function validateReview(payload, graph, final = false) {
  const { answers, review } = payload;
  check(review && graph.byId.has(review.currentId) && Array.isArray(review.feedback), 'Invalid review.');
  check(Array.isArray(answers) && answers.length === graph.order.length, 'Expected all screens.');
  const seen = new Set();
  const cleaned = answers.map((a) => {
    const q = graph.byId.get(a?.id);
    check(q && !seen.has(a.id), 'Unknown or duplicate screen.');
    seen.add(a.id);
    check(a.pick === null || q.options.some((o) => o.id === a.pick), 'Invalid option.');
    check(
      typeof a.seen === 'boolean' &&
        typeof a.flagged === 'boolean' &&
        textField(a.note, true) &&
        Array.isArray(a.feedback),
      'Invalid screen feedback.'
    );
    check(
      ['pending', 'approved', 'approve-with-changes', 'revise', 'rejected'].includes(a.decision),
      'Invalid decision.'
    );
    check(a.decision !== 'rejected' || !a.pick, 'Rejected options cannot have a pick.');
    check(
      !a.decision.startsWith('approve') || q.options.length === 1 || a.pick,
      'Pick an option before approving.'
    );
    return {
      id: q.id,
      pick: a.pick,
      note: a.note,
      seen: a.seen,
      flagged: a.flagged,
      decision: a.decision,
      feedback: a.feedback.map((f) => feedbackItem(f, q, graph)),
    };
  });
  const meta = {
    currentId: review.currentId,
    feedback: review.feedback.map((f) => feedbackItem(f, null, graph)),
  };
  if (review.draft) {
    check(!final, 'Finish editing your feedback first.');
    const q = graph.byId.get(review.draft.screenId);
    check(q, 'Unknown draft screen.');
    check(q.id === review.currentId, 'Review draft has a different screen.');
    meta.draft = {
      ...feedbackItem(review.draft, review.draft.scope === 'flow' ? null : q, graph, true),
      screenId: q.id,
    };
    if (review.draft.revision && meta.draft.kind === 'request') meta.draft.revision = true;
  }
  if (final) {
    const { outcome, acknowledgeUnseen } = review;
    check(
      ['approved', 'approve-with-changes', 'revise', 'feedback'].includes(outcome),
      'Choose how to send this review.'
    );
    if (outcome.startsWith('approve')) {
      check(
        !approvalIssues(cleaned, graph).length,
        'Resolve flags, revision requests and missing picks before approving.'
      );
      check(
        acknowledgeUnseen === true || cleaned.every((a) => a.seen),
        'Confirm approval of unseen screens.'
      );
      const requests = cleaned.some(changes) || meta.feedback.some((f) => f.kind === 'request');
      check(!requests || outcome === 'approve-with-changes', 'Confirm approval with changes.');
      for (const a of cleaned) a.decision = changes(a) ? 'approve-with-changes' : 'approved';
      meta.acknowledgeUnseen = cleaned.some((a) => !a.seen);
    }
    meta.outcome = outcome;
  }
  return { answers: cleaned, review: meta };
}
