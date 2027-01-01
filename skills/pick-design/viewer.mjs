// review.mjs embeds model.mjs and this controller in one local module.
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const icons = {
  brand: 'M12 3 2 9l10 6 10-6z M2 14l10 6 10-6',
  rail: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2 M9 4v16',
  flag: 'M5 21V4c5-4 9 4 15 0v11c-6 4-10-4-15 0',
  note: 'M4 17q-1-1-1-3V7q0-4 4-4h10q4 0 4 4v7q0 4-4 4H9l-6 3z M8 9h8 M8 13h5',
  check: 'm4 12 5 5L20 6',
  cloud: 'M7 17H6a5 5 0 0 1-1-10 7 7 0 0 1 13 2 4 4 0 1 1 0 8h-1 M9 14l2 2 4-5',
  pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  target: 'M12 2v20 M2 12h20 M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  left: 'm10 5-7 7 7 7 M4 12h17',
  right: 'm14 5 7 7-7 7 M3 12h17',
  play: 'M6 4v16l14-8z',
  pause: 'M8 5v14M16 5v14',
  sliders: 'M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9M6 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M8 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  stepBack: 'M5 5v14M19 5 8 12l11 7z',
  stepNext: 'M19 5v14M5 5l11 7-11 7z',
  down: 'm6 9 6 6 6-6',
  close: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 5 2.3q-2 1-2 2.7 M12 17h.01',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  external: 'M12 4H5a2 2 0 0 0-2 2v13q0 2 2 2h13q2 0 2-2v-7 M14 3h7v7 M21 3 10 14',
  expand: 'M3 9V3h6 M15 3h6v6 M3 15v6h6 M21 15v6h-6',
  focus: 'M3 5h18v14H3z',
  split: 'M3 5h18v14H3zM12 5v14',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  link: 'M10 13a5 5 0 0 1 0-7l2-2a5 5 0 0 1 7 7l-1 1 M14 11a5 5 0 0 1 0 7l-2 2a5 5 0 0 1-7-7l1-1',
  edit: 'M3 21l5-1L21 7l-4-4L4 16z M14 6l4 4',
  star: 'M12 3q1 8 9 9-8 1-9 9-1-8-9-9 8-1 9-9 M19 2v4m-2-2h4',
  history: 'M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v5l4 2',
  list: 'M3 6l2 2 3-4M12 6h9M3 13l2 2 3-4M12 13h9M4 20h3M12 20h9',
};
const icon = (name) =>
  name
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" aria-hidden="true"><path d="${icons[name]}"/></svg>`
    : '';
const key = (s) => (s ? '<kbd>' + esc(s) + '</kbd>' : '');
function btn(action, label, symbol = '', shortcut = '', cls = '', attrs = '') {
  const title = label + (shortcut ? ' (' + shortcut + ')' : '');
  const compact = cls.split(' ').includes('icon');
  const text = compact ? '' : '<span>' + esc(label) + '</span>' + key(shortcut);
  return `<button type="button" data-do="${esc(action)}" class="${cls}" aria-label="${esc(label)}" title="${esc(title)}" ${attrs}>${icon(symbol)}${text}</button>`;
}
const ib = (action, label, symbol, shortcut, on = false) =>
  btn(action, label, symbol, shortcut, 'icon' + (on ? ' on' : ''));
const divider = '<span class="divider"></span>';
const tool = (html) => '<div class="tool">' + html + '</div>';
const playback = createPlayback();
const qNow = () => graph.byId.get(review.currentId);
const answer = () => answers.get(review.currentId);
const option = () => qNow().options[index];
const edge = () => graph.edges.get(review.currentId);
// Keep the full graph for jumps, numbering in search and transition feedback.
const visibleOrder = () => reviewOrder(graph, answers, !deck.linked || review.fullFlow);
function navigation() {
  const ids = visibleOrder();
  const i = ids.indexOf(review.currentId);
  return { number: i + 1, total: ids.length, back: ids[i - 1], next: ids[i + 1] };
}
const hasHistory = (q) => q.previousFeedback.length || q.history?.length || deck.flowHistory?.length;
const isMac = /mac|iphone|ipad/i.test(navigator.platform);
const sendKey = isMac ? '⌘ ↵' : 'Ctrl ↵';
const narrow = matchMedia('(max-width: 920px)');
let deck, graph, answers, review, settings;
let index = 0,
  version = 'current',
  layoutOverride = null,
  reveal = false,
  notesOpen = false,
  summary = false;
let pin = null,
  activePin = null,
  keepNotesOpen = false,
  busy = false,
  done = false,
  mobileRail = false,
  changedIds;
let outcome = '',
  acknowledged = false,
  saveText = 'Saved',
  saveTimer,
  exitTimer;
let pane = 0,
  views = [],
  positions = new Map(),
  saveChain = Promise.resolve();
let dirty = false,
  serial = 0,
  lastFocus,
  modalReturn,
  returnToSummary = false;
const token = new URLSearchParams(location.search).get('token');
function error(message = '') {
  $('error').hidden = !message;
  $('error').textContent = message;
}
async function api(path, body, keepalive = false) {
  const res = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    keepalive,
    headers: { 'X-Review-Token': token, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not contact the review.');
  return data;
}
function snapshot(meta = review) {
  return { answers: [...answers.values()], review: meta };
}
function status(text) {
  saveText = text;
  if ($('save')) $('save').textContent = text;
}
function persist(delay = 0) {
  if (busy || done) return;
  serial++;
  dirty = true;
  status('Saving…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, delay);
}
function flush() {
  if (!dirty || busy || done) return;
  const id = serial;
  const payload = structuredClone(snapshot());
  dirty = false;
  saveChain = saveChain
    .then(() => api('progress', payload))
    .then(() => {
      if (serial === id) {
        status('Saved');
        error();
      }
    })
    .catch((err) => {
      if (serial === id) {
        dirty = true;
        status('Retry save');
        error('Unable to save. ' + err.message);
      }
    });
}
window.addEventListener('pagehide', () => {
  if (!done && !busy && review && (dirty || saveText !== 'Saved')) {
    api('progress', snapshot(), true).catch(() => {});
  }
});
function prefs() {
  const snapshot = { ...settings };
  saveChain = saveChain.then(() => api('layout', snapshot, true))
    .catch((err) => error('Preferences could not be saved. ' + err.message));
}
function postNative(type) {
  window.webkit?.messageHandlers?.pickDesign?.postMessage({ type });
}
async function submit() {
  if (!summary || busy || !outcome || $('send').disabled) return;
  busy = true;
  $('summary').inert = $('header').inert = true;
  $('send').textContent = 'Sending…';
  postNative('submitting');
  try {
    await saveChain;
    await api('submit', snapshot({ ...review, outcome, acknowledgeUnseen: acknowledged }));
    done = true;
    document.body.innerHTML =
      '<div class="report"><h1>Review sent</h1><p>You can close this window.</p></div>';
    postNative('submitted');
  } catch (err) {
    postNative('submit_failed');
    busy = false;
    $('summary').inert = $('header').inert = false;
    renderSummary();
    error('Could not send. ' + err.message);
  }
}

function stateOf(a, showLabel = true) {
  if (a.flagged) return ['Flagged', 'warn', 'flag'];
  if (a.decision === 'rejected') return ['Rejected', 'warn', 'close'];
  if (a.decision === 'revise') return ['Revise', 'warn', 'edit'];
  if (changes(a) && a.decision !== 'approve-with-changes') return ['Changes requested', 'warn', 'edit'];
  if (a.decision === 'approve-with-changes') return ['With changes', 'good', 'check'];
  const q = graph.byId.get(a.id);
  if (a.carried) {
    const winner = q.options.find((o) => o.id === a.pick);
    return ['Approved earlier' + (winner && showLabel ? ' · ' + winner.label : ''), 'good', 'check'];
  }
  if (a.pick && q.options.length > 1) {
    const label = q.options.find((o) => o.id === a.pick).label;
    return [showLabel ? 'Selected · ' + label : 'Selected', 'good', 'check'];
  }
  if (a.decision === 'approved') return ['Approved', 'good', 'check'];
  if (q.revision === 'approved') return ['Approval removed', 'warn', ''];
  if (q.revision === 'changed') return ['Changed since approval', 'warn', 'history'];
  if (q.revision === 'new') return ['New screen', '', ''];
  if (q.revision === 'open') return ['Still open', '', ''];
  return [!a.seen ? 'Unseen' : q.options.length > 1 ? 'No selection' : 'Viewed', '', ''];
}
function thumbUrl(q, a) {
  return (q.options.find((o) => o.id === a.pick) || q.options[0]).imageUrl;
}
function thumb(q, a) {
  return `<span class="thumb"><img src="${esc(thumbUrl(q, a))}" alt="" loading="lazy"></span>`;
}
function renderHeader() {
  $('header').innerHTML = `
    <span class="brand">${icon('brand')}</span>
    <span id="deck-title" class="clip" title="${esc(deck.from)}">${esc(deck.title)}</span>
    ${divider}${!summary ? ib('rail', 'Toggle screens', 'rail', 'T', railVisible()) : ''}
    <div class="grow clip muted optional">${esc(deck.from)}</div>
    <span class="grow"></span>
    <button class="save" data-do="save" title="Save progress">${icon('cloud')}<span id="save">${saveText}</span></button>
    ${ib('help', 'Keyboard shortcuts', 'help', '?')}
    ${summary ? btn('back', 'Back to designs', 'left', 'Esc', 'outline') : btn('summary', 'Summary', 'list', 'R', 'dark')}`;
}
function railVisible() {
  return narrow.matches ? mobileRail : settings.sidebar;
}
function railStep(id, i) {
  const q = graph.byId.get(id);
  const previous = graph.byId.get(graph.order[i - 1]);
  let heading = '';
  if (q.section !== previous?.section) {
    if (q.section) heading = `<h2 class="screen-section">${esc(q.section)}</h2>`;
    else if (previous?.section) heading = '<hr class="section-break">';
  }
  return `${heading}<button class="step" data-do="go:${i}" title="${esc(q.title)}">
    ${thumb(q, answers.get(id))}<span class="grow"><strong>${esc(q.title)}</strong>
    <small class="row"></small></span></button>`;
}
function updateStep(step, id) {
  const q = graph.byId.get(id);
  const a = answers.get(id);
  const img = step.querySelector('img');
  const src = thumbUrl(q, a);
  if (img.getAttribute('src') !== src) img.src = src;
  const status = step.querySelector('small');
  const [state, color, symbol] = stateOf(a);
  const count = a.feedback.length + (a.note ? 1 : 0);
  const display = state + ':' + count;
  if (status.dataset.state === display) return;
  status.dataset.state = display;
  status.className = 'row ' + color;
  status.innerHTML =
    icon(symbol) + '<span class="step-status" title="' + esc(state) + '">' +
    esc(state === 'Changes requested' ? 'Changes' : state) + '</span>' +
    (q.changed && symbol !== 'history' && q.revision !== 'new' ? '<span title="Updated" aria-label="Updated">' + icon('history') + '</span>' : '') +
    (count ? `<span class="note-count" aria-label="${count} feedback items">${icon('note')}${count}</span>` : '');
}
function renderRail() {
  const rail = $('rail');
  rail.hidden = !railVisible();
  if (rail.hidden) return;
  // Keep thumbnail nodes and scroll position even when switching lists.
  if (!$('steps')) {
    rail.innerHTML = `
      <div class="row section"><span class="eyebrow">Screens · ${graph.order.length}</span>
      ${ib('jump', 'Jump to screen', 'search', 'G')}${ib('rail', 'Close screens', 'close', 'Esc')}</div>
      ${deck.linked ? '<div id="filters" role="group" aria-label="Screen list"></div>' : ''}
      <div id="steps" class="scroll">${graph.order.map(railStep).join('')}</div>
      <div class="rail-foot"></div>`;
  }
  rail.querySelector('[data-do="rail"]').hidden = !narrow.matches;
  const steps = $('steps').querySelectorAll('.step');
  if (deck.linked) {
    const pending = new Set(reviewOrder(graph, answers, false));
    const count = pending.size;
    $('filters').innerHTML =
      btn('focusReview', 'To review · ' + count, '', '', '', 'aria-pressed="' + !review.fullFlow + '"' + (count ? '' : ' disabled')) +
      btn('fullFlow', 'All · ' + graph.order.length, '', '', '', 'aria-pressed="' + review.fullFlow + '"');
    steps.forEach((step, i) => { step.hidden = !review.fullFlow && !pending.has(graph.order[i]); });
    for (const heading of $('steps').querySelectorAll('.screen-section, .section-break')) {
      let row = heading.nextElementSibling;
      while (row?.matches('.step[hidden]')) row = row.nextElementSibling;
      heading.hidden = !row?.matches('.step');
    }
  }
  steps.forEach((step, i) => updateStep(step, graph.order[i]));
  const current = steps[edge().number - 1];
  if (!current.hasAttribute('aria-current')) {
    rail.querySelector('[aria-current]')?.removeAttribute('aria-current');
    current.setAttribute('aria-current', 'step');
  }
  const flags = [...answers.values()].filter((a) => a.flagged).length;
  const foot = rail.querySelector('.rail-foot');
  if (foot.dataset.flags !== String(flags)) {
    foot.dataset.flags = flags;
    foot.hidden = !flags && !changedIds.length;
    foot.innerHTML =
      (changedIds.length ? btn('changed', 'Updated · ' + changedIds.length, 'history', '.') : '') +
      (flags ? btn('flagged', 'Flagged · ' + flags, 'flag', 'J') : '');
  }
  current.scrollIntoView({ block: 'nearest' });
}
function layoutMode() {
  if (version !== 'current' || qNow().options.length === 1) return 'focus';
  if (layoutOverride) return layoutOverride;
  if (settings.layout !== 'auto') return settings.layout;
  const count = qNow().options.length;
  const portrait = qNow().options.every((o) => o.width && o.width / o.height < 0.85);
  const w = $('main').clientWidth,
    h = $('main').clientHeight;
  if (w / count >= (portrait ? 280 : 380)) return 'split';
  if (!portrait && count === 4 && w >= 1020 && h >= 850) return 'grid';
  return 'focus';
}
function versionControls() {
  if (!qNow().options.some((o) => o.previous)) return '';
  const versions = [
    ['before', 'Original', 'View the previous design'],
    ['current', 'Updated', 'View the new designs'],
    ['both', 'Compare', 'Compare the original with ' + option().label],
  ];
  return `<div class="tool versions" role="group" aria-label="Design version" ${option().previous ? '' : 'inert'}>` +
    versions.map(([id, label, hint]) =>
      `<button data-do="version:${id}" aria-pressed="${version === id}" title="${esc(hint)} (D)">${label}</button>`
    ).join('') + '</div>';
}
function renderHeading() {
  const q = qNow();
  const count = q.options.length;
  const revision = answer().carried ? '<span class="good">Approved earlier</span>' :
    q.revision === 'changed' ? '<span class="warn">Changed since approval</span>' :
    q.revision === 'new' ? '<span class="muted">New screen</span>' : '';
  $('heading').innerHTML = `
    <div class="heading-copy"><div class="row wrap"><h1>${esc(q.title)}</h1>
      ${count > 1 ? '<span class="alternative-count">' + count + ' alternatives</span>' : ''}
      ${revision || (q.changed && q.options.some((o) => !o.previous)
        ? `<span class="muted" ${option().previous ? 'inert' : ''}>Updated</span>` : '')}</div>
      ${q.context ? '<p class="context">' + esc(q.context) + '</p>' : ''}
    </div><div class="row tools">
    ${versionControls()}
    ${count > 1 && layoutMode() === 'focus' ? tool(btn('showAll', 'Show all', 'split')) : ''}
    ${count > 1 ? tool(ib('layouts', 'Comparison layout · ' + layoutMode(), layoutMode(), 'V')) : ''}
    ${count > 1 || version === 'both' ? tool(ib('sync', 'Sync zoom and scrolling', 'link', 'Y', settings.sync)) : ''}
    ${tool(ib('out', 'Zoom out', 'minus', '−') + '<button id="zoom-label" data-do="zoom" title="Zoom options">Fit</button>' + ib('in', 'Zoom in', 'plus', '+'))}
    ${tool(ib('clean', 'Distraction-free view', 'expand', 'Space'))}
    </div>`;
}
function selectButton(i) {
  const o = qNow().options[i];
  const selected = answer().pick === o.id;
  const action = selected ? 'Deselect' : 'Select';
  return `<button data-do="select:${i}" class="select-option ${selected ? 'on good' : 'outline'}"
    aria-label="${action} ${esc(o.label)}" title="${action} ${esc(o.label)}">
    ${selected ? icon('check') : ''}${action}${key('A')}</button>`;
}
function previewButton(o, i, gallery) {
  const chosen = answer().pick === o.id;
  const active = !gallery && i === index;
  const label = 'Preview ' + o.label + (chosen ? ' (selected)' : '');
  return `<button data-do="preview:${i}" aria-label="${esc(label)}" title="${esc(label)}"
    ${active ? 'aria-current="true"' : ''}>
    ${key(i + 1)}<span class="choice-label">${esc(o.label)}</span>
    ${reveal && o.recommended ? icon('star') : ''}
    ${gallery ? icon('expand') : chosen ? '<span class="good">' + icon('check') + '</span>' : ''}
  </button>`;
}
function renderOptions() {
  const q = qNow();
  if (version === 'before') {
    $('options').replaceChildren();
    return;
  }
  const rec = q.options.find((opt) => opt.recommended);
  const compared = q.options.length > 1;
  const focus = compared && layoutMode() === 'focus';
  const choicebar = focus
    ? `<div class="row preview-controls"><div class="row choicebar" role="group" aria-label="Preview alternatives">
        ${ib('previewPrev', 'Preview previous option', 'left', '[')}
        ${q.options.map((opt, i) => previewButton(opt, i, false)).join('')}
        ${ib('previewNext', 'Preview next option', 'right', ']')}
      </div>${selectButton(index)}</div>`
    : '';
  let detail = focus
    ? q.options.map((o, i) =>
        `<div class="tradeoff" aria-hidden="${i !== index}"><b>${esc(o.label)}</b>${o.cost ? ' · ' + esc(o.cost) : ''}</div>`
      ).join('')
    : '';
  if (reveal && rec)
    detail += `<div><strong>Recommended · ${esc(rec.label)}</strong> ${esc(rec.rationale || rec.cost)}</div>`;
  $('options').innerHTML = pin
    ? '<div class="row wrap">' +
      icon('target') +
      ' Click the design or move with W A S D · Shift for fine steps ' +
      btn('place', 'Place pin', '', 'Enter', 'primary') +
      btn('cancelPin', 'Cancel', '', 'Esc', 'outline') +
      '</div>'
    : choicebar + (detail ? '<div class="detail">' + detail + '</div>' : '');
}
function renderActions() {
  const q = qNow(),
    a = answer(),
    route = navigation(),
    o = option();
  const counter = `<button type="button" data-do="counter" class="count" title="Jump to screen (G)"
    aria-label="Screen ${route.number} of ${route.total}, jump to screen">${deck.linked && !review.fullFlow ? '<span>To review</span> ' : ''}${route.number} / ${route.total}${icon('down')}</button>`;
  const count = a.feedback.length + review.feedback.length + (a.note ? 1 : 0);
  const multi = q.options.length > 1;
  if (version === 'before') {
    $('actions').innerHTML =
      btn('after', 'View updated design', 'right', '', 'primary') +
      '<span class="grow"></span><small>Original · Read only</small>' +
      counter +
      btn('prev', 'Back', 'left', '', 'outline icon', route.back ? '' : 'disabled') +
      btn('next', route.next ? 'Next' : 'Summary', 'right', '', 'outline');
    return;
  }
  const rec = q.options.some((opt) => opt.recommended);
  const approved = a.decision.startsWith('approve');
  const revising = ['rejected', 'revise'].includes(a.decision);
  $('actions').innerHTML = `
    ${!multi || (a.pick && changes(a)) ? btn('approve', approved ? 'Undo approval' : changes(a) ? 'Approve changes' : 'Approve', 'check', multi ? '' : 'A', approved ? 'on good' : 'outline') : ''}
    ${btn('revise', revising ? 'Undo ' + (multi ? 'rejection' : 'revision') : multi ? 'Reject all' : 'Request changes', multi ? 'close' : 'edit', 'X', revising ? 'on warn' : '')}
    ${divider}${btn('pin', pin ? 'Cancel pin' : 'Pin', 'pin', 'P', pin ? 'on' : '')}
    ${btn('notes', 'Feedback' + (count ? ' · ' + count : hasHistory(q) ? ' · Previous' : ''), 'note', 'C', notesOpen ? 'on' : '', 'aria-controls="notes" aria-expanded="' + notesOpen + '"')}
    ${ib('flag', a.flagged ? 'Remove flag' : 'Flag for later', 'flag', 'L', a.flagged)}
    ${rec ? ib('recommend', reveal ? 'Hide recommendation' : 'Reveal recommendation', 'star', 'M', reveal) : ''}
    ${q.options.some((opt) => opt.link)
      ? `<a ${o.link ? 'href="' + esc(o.link) + '"' : 'inert'} class="icon" target="_blank" title="Open in Paper" aria-label="Open in Paper" rel="noopener noreferrer">${icon('external')}</a>`
      : ''}
    <span class="grow"></span>
    <div class="row navigation">${counter}
    ${btn('prev', 'Back', 'left', '', 'outline icon', route.back ? '' : 'disabled')}
    ${btn('next', route.next ? 'Next' : 'Summary', 'right', '', 'primary')}</div>`;
}

function positionFor(i, before) {
  const id = settings.sync ? 'shared' : i + (before ? '-before' : '-after');
  if (!positions.has(id)) positions.set(id, { zoom: 'fit', x: 0.5, y: 0 });
  return positions.get(id);
}
function placeCursor() {
  const el = views[pane]?.frame.querySelector('.cursor');
  if (el && pin) {
    el.style.left = pin.x * 100 + '%';
    el.style.top = pin.y * 100 + '%';
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}
function measureAll(batch) {
  // Align the designs even when a trade-off wraps onto a second line.
  if (batch[0]?.controls) {
    const height = Math.max(...batch.map((v) => v.controls.firstElementChild.offsetHeight));
    for (const v of batch) v.controls.style.minHeight = height + 'px';
  }
  batch.forEach(measure);
}
function measure(view) {
  const { box, frame, image, data, pos } = view;
  const pad = parseFloat(getComputedStyle(box).paddingLeft) * 2;
  const w = data.width || image.naturalWidth / data.scale;
  const h = data.height || image.naturalHeight / data.scale;
  if (!w || !h) return;
  const fitW = Math.max(1, box.clientWidth - pad) / w;
  // Centre each caption with its image. The fitted viewport can be shorter than the
  // tile, so calculate the space available from the tile even as the window grows.
  const available = view.tile.clientHeight - (box.previousElementSibling?.offsetHeight || 0);
  const fitH = Math.max(1, available - pad) / h;
  const scale = pos.zoom === 'fit' ? Math.min(fitW, fitH, 1) : pos.zoom === 'width' ? fitW : pos.zoom;
  view.scale = scale;
  frame.style.width = Math.floor(w * scale) + 'px';
  frame.style.height = Math.floor(h * scale) + 'px';
  moveToPosition(view);
}
function moveToPosition(view) {
  const { box, pos } = view;
  box.scrollLeft = pos.x * (box.scrollWidth - box.clientWidth);
  box.scrollTop = pos.y * (box.scrollHeight - box.clientHeight);
  view.left = box.scrollLeft;
  view.top = box.scrollTop;
}
function track(view) {
  const { box, pos } = view;
  if (!views.includes(view) || (view.left === box.scrollLeft && view.top === box.scrollTop)) return;
  const dx = box.scrollWidth - box.clientWidth,
    dy = box.scrollHeight - box.clientHeight;
  if (dx > 0) pos.x = box.scrollLeft / dx;
  if (dy > 0) pos.y = box.scrollTop / dy;
  view.left = box.scrollLeft;
  view.top = box.scrollTop;
  for (const other of views) if (other !== view && other.pos === pos) moveToPosition(other);
}
function updateZoomLabel() {
  const v = views[pane];
  if ($('zoom-label') && v)
    $('zoom-label').textContent =
      v.pos.zoom === 'fit' ? 'Fit' : v.pos.zoom === 'width' ? 'Width' : Math.round(v.pos.zoom * 100) + '%';
}
function zoom(value) {
  const v = views[pane];
  if (!v) return;
  if (['in', 'out'].includes(value))
    value = Math.max(0.05, Math.min(8, (v.scale || 1) * (value === 'in' ? 1.25 : 0.8)));
  v.pos.zoom = value;
  if (value === 'fit' || value === 'width') Object.assign(v.pos, { x: 0.5, y: 0 });
  measureAll(views);
  updateZoomLabel();
  placeCursor();
}
function activate(view) {
  if (!views.includes(view) || pin) return;
  pane = views.indexOf(view);
  const different = index !== view.i;
  index = view.i;
  for (const v of views) v.tile.classList.toggle('active', v === view);
  updateZoomLabel();
  if (different) {
    renderHeading();
    renderOptions();
    renderActions();
    updateZoomLabel();
  }
}
function renderCanvas() {
  const opts = qNow().options;
  const points = answer().feedback.filter((f) => f.scope === 'point');
  const layout = layoutMode();
  const items =
    version === 'both'
      ? [
          [index, true],
          [index, false],
        ]
      : layout === 'focus'
        ? [[index, version === 'before']]
        : opts.map((_, i) => [i, false]);
  const canvas = $('canvas');
  canvas.dataset.mode = layout;
  canvas.dataset.narrow = $('main').clientWidth < 700 ? 'yes' : 'no';
  const cols = layout === 'grid' ? Math.min(items.length, $('main').clientWidth < 700 ? 1 : 2) : items.length;
  const sheet = document.createElement('div');
  sheet.className = 'sheet pending';
  const gallery = layout !== 'focus';
  sheet.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(' + (gallery ? '235px' : '0') + ',1fr))';
  const rows = Math.ceil(items.length / cols);
  sheet.style.gridTemplateRows = 'repeat(' + rows + ', minmax(' + (gallery ? '240px' : '0') + ',1fr))';
  canvas.classList.toggle('pinning', !!pin);
  views = [];
  for (const [i, before] of items) {
    const o = opts[i],
      data = before ? o.previous : o;
    const updated = opts.length > 1 ? 'Updated · ' + o.label : 'Updated';
    const title = before ? 'Original' : version === 'both' ? updated : o.label;
    const tile = document.createElement('div');
    tile.className = 'tile' + (answer().pick === o.id && !before && opts.length > 1 ? ' chosen' : '');
    const pins = points
      .map((f, n) =>
        !before && f.optionId === o.id
          ? `<button type="button" class="pin ${f.kind}${activePin === f.id ? ' selected' : ''}"
            style="left:${f.x * 100}%;top:${f.y * 100}%" data-do="showPin:${answer().feedback.indexOf(f)}"
            aria-controls="notes" title="${esc(f.text)}" aria-label="Pin ${n + 1} · ${esc(f.text)}">${n + 1}</button>`
          : ''
      )
      .join('');
    const draft = review.draft;
    const earlier = activePin?.scope === 'point' && priorPinTarget(activePin);
    const priorMarker = earlier && earlier.index === i && earlier.before === before
      ? `<span class="pin selected earlier" style="left:${activePin.x * 100}%;top:${activePin.y * 100}%"
          title="${esc(activePin.text)}">${icon('pin')}</span>` : '';
    const editingPin = !before && draft?.scope === 'point' && draft.optionId === o.id &&
      !points.some((f) => f.id === draft.id);
    const caption = version !== 'current'
      ? '<div class="row caption"><span class="clip">' + esc(title) + '</span></div>'
      : gallery
        ? `<div class="alternative"><div class="alternative-body">
            <div class="row">${previewButton(o, i, true)}${selectButton(i)}</div>
            ${o.cost ? '<p>' + esc(o.cost) + '</p>' : ''}
          </div></div>`
        : '';
    tile.innerHTML = `${caption}
      <div class="viewport" tabindex="0" role="region" aria-label="${esc(title)}">
        <div class="frame"><img alt="${esc(o.label + (before ? ' (previous)' : ''))}" draggable="false">${pins}${priorMarker}
          ${editingPin ? `<span class="cursor" style="left:${draft.x * 100}%;top:${draft.y * 100}%">${icon('target')}</span>` : ''}
          ${pin && i === index && !before ? '<span class="cursor">' + icon('target') + '</span>' : ''}
        </div>
      </div>`;
    sheet.append(tile);
    const controls = tile.querySelector('.alternative');
    if (controls) controls.inert = !!pin;
    const box = tile.querySelector('.viewport'),
      frame = tile.querySelector('.frame'),
      image = tile.querySelector('img');
    const v = { i, before, tile, controls, box, frame, image, data, pos: positionFor(i, before) };
    views.push(v);
    controls?.addEventListener('focusin', () => activate(v));
    box.addEventListener('scroll', () => track(v));
    box.addEventListener('focusin', () => activate(v));
    box.addEventListener('pointerdown', () => activate(v));
    frame.addEventListener('click', (e) => {
      if (e.target.closest('button') || before) return;
      if (pin) {
        const rect = frame.getBoundingClientRect();
        index = i;
        pin = { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
        placePin();
      } else if (items.length > 1 && version === 'current') preview(i);
      else zoom(v.pos.zoom === 'fit' ? 1 : 'fit');
    });
  }
  pane = Math.max(
    0,
    views.findIndex((v) => v.i === index && !v.before)
  );
  views[pane].tile.classList.add('active');
  updateZoomLabel();
  presentGrid(sheet, views);
}

async function decodeImage(view) {
  const { image, data } = view;
  image.src = data.imageUrl;
  try {
    await image.decode();
  } catch {
    const message = document.createElement('span');
    message.className = 'image-error';
    message.setAttribute('role', 'alert');
    message.textContent = 'Unable to display ' + image.alt + '. Check the exported image.';
    image.replaceWith(message);
  }
}

async function presentGrid(sheet, batch) {
  // Keep the last decoded grid visible. A rapid second navigation drops only the pending one.
  const canvas = $('canvas');
  canvas.querySelector('.pending')?.remove();
  const previous = canvas.firstElementChild;
  const images = previous?.querySelectorAll('.frame img');
  canvas.append(sheet);
  if (batch.every((v, i) => images?.[i]?.getAttribute('src') === v.data.imageUrl)) {
    // Redrawing feedback or choosing a comparison can reuse the images synchronously.
    sheet.scrollTop = previous.scrollTop;
    sheet.scrollLeft = previous.scrollLeft;
    batch.forEach((v, i) => {
      v.image.replaceWith(images[i]);
      v.image = images[i];
    });
  } else {
    canvas.inert = true;
    canvas.setAttribute('aria-busy', 'true');
    measureAll(batch);
    await Promise.all(batch.map(decodeImage));
    if (views !== batch) return; // Navigated again or opened the summary.
  }

  previous?.remove();
  sheet.classList.remove('pending');
  canvas.inert = false;
  canvas.removeAttribute('aria-busy');
  playback.mount(batch, review.currentId, !!(pin || activePin || review.draft));
  measureAll(batch);
  placeCursor();
  if (activePin) revealActivePin();
  if (batch[pane].restoreFocus && document.activeElement === $('main')) restore('@canvas');
  if (!answer().seen && batch.some((v) => !v.before) && batch.every((v) => v.image.isConnected)) {
    answer().seen = true;
    const step = $('steps')?.querySelector('[aria-current]');
    if (step && railVisible()) updateStep(step, review.currentId);
    persist();
  }
}
function layoutChanged() {
  return (
    $('canvas').dataset.mode !== layoutMode() ||
    ($('canvas').dataset.mode === 'grid' &&
      $('main').clientWidth < 700 !== ($('canvas').dataset.narrow === 'yes'))
  );
}
new ResizeObserver(() => {
  if (!deck || done || summary || busy) return;
  if (layoutChanged()) {
    // The new controls can change the canvas height. Rebuild outside the resize callback.
    requestAnimationFrame(() => {
      if (done || summary || busy || !layoutChanged()) return;
      renderHeading();
      renderOptions();
      renderCanvas();
    });
  }
  measureAll(views);
  if (activePin) revealActivePin();
}).observe($('canvas'));

function remember() {
  return (
    document.activeElement?.dataset.do ||
    (document.activeElement?.classList.contains('viewport') ? '@canvas' : '')
  );
}
function restore(name) {
  if (name === '@canvas' && $('canvas').hasAttribute('aria-busy')) {
    views[pane].restoreFocus = true;
    name = 'main';
  }
  const target =
    name === '@canvas'
      ? views[pane]?.box
      : [...document.querySelectorAll('[data-do]')].find(
          (el) => el.dataset.do === name && !el.closest('[inert]') && el.getClientRects().length
        );
  (target || $('main')).focus({ preventScroll: true });
}
function draw(focus = remember()) {
  $('workspace').hidden = summary;
  $('summary').hidden = !summary;
  renderHeader();
  if (summary) {
    renderSummary();
    return;
  }
  renderRail();
  renderHeading();
  renderOptions();
  renderActions();
  renderNotes();
  renderCanvas();
  restore(focus);
}
function startingOption(q, a) {
  const preferred = a.pick
    ? q.options.findIndex((o) => o.id === a.pick)
    : q.options.findIndex((o) => o.previous);
  return Math.max(0, preferred);
}
function go(id) {
  if (!id || !graph.byId.has(id)) return;
  if (review.draft) return resumeDraft();
  const a = answers.get(id);
  if (deck.linked && !visibleOrder().includes(id)) review.fullFlow = true;
  index = startingOption(graph.byId.get(id), a);
  review.currentId = id;
  activePin = null;
  version = 'current';
  layoutOverride = null;
  positions.clear();
  pin = null;
  reveal = mobileRail = summary = false;
  $('summary').replaceChildren();
  if (narrow.matches) notesOpen = false;
  if (notesOpen) lastFocus = 'notes';
  draw('main');
  $('announce').textContent = qNow().title;
  persist();
}
function setFullFlow(full) {
  if (!deck.linked) return;
  const pending = reviewOrder(graph, answers, false);
  if (!full && !pending.length) return;
  review.fullFlow = full;
  if (!full && !pending.includes(review.currentId)) go(pending[0]);
  else {
    renderRail();
    renderActions();
    restore(full ? 'fullFlow' : 'focusReview');
    persist();
  }
  $('announce').textContent = full ? 'Showing all screens' : 'Showing screens to review';
}
function cycle(ids, delta = 1) {
  if (!ids.length) return;
  const i = ids.indexOf(review.currentId);
  go(ids[i < 0 ? (delta > 0 ? 0 : ids.length - 1) : (i + delta + ids.length) % ids.length]);
}
function preview(i) {
  if (pin || qNow().options.length === 1 || !qNow().options[i]) return;
  index = i;
  if (version === 'before' || !option().previous) version = 'current';
  layoutOverride = 'focus';
  draw();
  $('announce').textContent = 'Previewing ' + option().label;
}
function toggleSelection(i) {
  if (!qNow().options[i] || qNow().options.length === 1 || pin || version === 'before') return;
  const a = answer();
  delete a.carried;
  index = i;
  a.pick = a.pick === option().id ? null : option().id;
  a.decision = a.pick && !changes(a) ? 'approved' : 'pending';
  draw();
  persist();
  $('announce').textContent = a.pick ? 'Selected ' + option().label : 'Selection cleared';
}
function approve() {
  if (version === 'before') {
    version = 'current';
    draw();
    return;
  }
  const a = answer();
  if (qNow().options.length > 1 && (!a.pick || !changes(a))) return;
  delete a.carried;
  a.decision = a.decision.startsWith('approve')
    ? 'pending'
    : changes(a)
      ? 'approve-with-changes'
      : 'approved';
  if (a.decision === 'pending' && qNow().options.length === 1) a.pick = null;
  draw();
  persist();
}
function clean(toggle) {
  document.body.classList.toggle('clean', toggle);
  $('leave')?.remove();
  if (toggle && review.draft) {
    document.body.classList.remove('clean');
    return resumeDraft();
  }
  if (toggle) {
    notesOpen = false;
    activePin = null;
    $('workspace').insertAdjacentHTML(
      'beforeend',
      btn('clean', 'Exit focus', '', 'Esc', 'exit-clean outline', 'id="leave"')
    );
    showExit();
  }
  draw('main');
}
function showExit() {
  if (!document.body.classList.contains('clean')) return;
  clearTimeout(exitTimer);
  document.body.classList.add('show-exit');
  exitTimer = setTimeout(() => document.body.classList.remove('show-exit'), 1400);
}
document.addEventListener('pointermove', showExit);

function scopeLabel(f, q = qNow()) {
  const o = q.options.find((o) => o.id === f.optionId);
  switch (f.scope) {
    case 'flow':
      return 'Entire flow';
    case 'screen':
      return 'This screen';
    case 'transition':
      return 'To ' + graph.byId.get(f.to).title;
    case 'option':
      return o.label;
    case 'point':
      return q.options.length > 1 ? 'Pinned on ' + o.label : 'Pinned spot';
  }
}
function kindLabel(f) {
  return f.kind === 'request' ? 'Change request' : 'Note';
}
function pinLocation(f) {
  return Math.round(f.x * 100) + '%, ' + Math.round(f.y * 100) + '%';
}
function feedbackSummary(a, q) {
  let number = 0;
  return a.feedback.map((f) => {
    const scope = f.scope === 'point'
      ? 'Pin ' + ++number + ' · ' + scopeLabel(f, q) + ' · ' + pinLocation(f)
      : scopeLabel(f, q);
    return `<p><b>${kindLabel(f)} · ${esc(scope)}</b> — ${esc(f.text)}</p>`;
  }).join('');
}
function noteCards(list, flow = false) {
  let number = 0;
  return list.map((f, i) => {
    const point = f.scope === 'point';
    if (point) number++;
    if (review.draft?.id === f.id) return '';
    const selected = activePin === f.id;
    const marker = point
      ? `<button type="button" class="locate ${f.kind}" data-do="locate:${i}"
          title="Show pin ${number} · ${pinLocation(f)}" aria-label="Show pin ${number} on design"
          ${review.draft ? 'disabled' : ''}>${number}</button>`
      : '';
    const scope = point && qNow().options.length === 1 ? '' : scopeLabel(f);
    const actions = review.draft ? '' : `<div class="row note-actions">
      ${btn((flow ? 'editFlow:' : 'edit:') + i, 'Edit')}
      ${btn((flow ? 'delFlow:' : 'del:') + i, 'Remove')}
    </div>`;
    return `<div class="note${selected ? ' selected' : ''}">
      <div class="row">${marker}<strong class="${f.kind === 'request' ? 'warn' : ''}">${kindLabel(f)}</strong>
      ${scope ? '<span class="muted clip" title="' + esc(scope) + '">· ' + esc(scope) + '</span>' : ''}</div>
      <p>${esc(f.text)}</p>${actions}</div>`;
  }).join('');
}
// Only locate old pins on their exact source frame. A removed alternative's
// feedback stays readable even if there is no longer a frame to put it on.
function priorPinTarget(f) {
  if (f.scope !== 'point' || !f.frameId || ![f.x, f.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) return;
  const opts = qNow().options;
  for (const [index, o] of opts.entries()) {
    if (f.optionId !== o.id && !(opts.length === 1 && f.onWinner)) continue;
    if (f.frameId === o.frameId) return { index, before: false };
    if (f.frameId === o.previous?.frameId) return { index, before: true };
  }
}
function earlierCard(f, i) {
  const scope = f.scope === 'transition' ? 'To ' + (f.toTitle || f.to) :
    f.scope === 'point' ? 'Pin · ' + f.optionLabel + ' · ' + pinLocation(f) :
    f.scope === 'option' ? f.optionLabel : scopeLabel(f);
  return `<div class="note${activePin === f ? ' selected' : ''}">
    <strong>Earlier ${kindLabel(f).toLowerCase()} · ${esc(scope)}</strong>
    <p>${esc(f.text)}</p>
    ${!review.draft && priorPinTarget(f) ? btn('priorPin:' + i, 'Show earlier pin', 'pin') : ''}
  </div>`;
}
function renderNotes() {
  const panel = $('notes'),
    f = review.draft,
    a = answer(),
    q = qNow();
  panel.inert = !notesOpen;
  if (!notesOpen) return;
  const body = $('notes-body');
  const top = body.dataset.screen === q.id ? body.querySelector('.scroll')?.scrollTop : 0;
  body.dataset.screen = q.id;
  const old = q.previousFeedback
    .map((t) => '<div class="note"><strong>Previous round</strong><p>' + esc(t) + '</p></div>')
    .join('');
  const legacy = a.note && f?.id !== 'legacy'
    ? '<div class="note"><strong>Earlier note</strong><p>' +
      esc(a.note) +
      '</p>' +
      (f ? '' : btn('oldNote', 'Edit')) +
      '</div>'
    : '';
  const cards = legacy + noteCards(a.feedback) + noteCards(review.feedback, true) + old +
    (q.history || []).map(earlierCard).join('') + (deck.flowHistory || []).map(earlierCard).join('');
  const empty = f ? '' : `<p class="empty">${icon('note')}No feedback on this screen yet.</p>`;
  body.innerHTML = `<div class="section row"><h2>Feedback</h2>${ib('closeNotes', f ? 'Save and close feedback' : 'Close feedback', 'close', 'Esc')}</div>
    <div class="scroll">${cards || empty}</div>
    <div class="composer${f ? ' writing' : ''}" id="composer"></div>`;
  if (f) {
    renderComposer(f, q, a);
  } else {
    $('composer').innerHTML =
      '<div class="row wrap">' +
      btn('note', 'Add note', 'plus', 'N', 'primary grow') +
      btn('pin', 'Pin', 'pin', 'P', 'outline') +
      '</div>';
  }
  body.querySelector('.scroll').scrollTop = top || 0;
  body.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
}
function renderComposer(f, q, a) {
  const scopes = [
    { scope: 'screen' },
    ...(q.options.length > 1 ? q.options.map((o) => ({ scope: 'option', optionId: o.id })) : []),
  ];
  const next = edge().next;
  if (next) scopes.push({ scope: 'transition', to: next });
  // A saved comment may refer to a former destination in an older deck.
  if (f.scope === 'transition' && f.to !== next) scopes.push({ scope: 'transition', to: f.to });
  scopes.push({ scope: 'flow' });
  if (f.scope === 'point') scopes.unshift({ scope: f.scope, optionId: f.optionId, x: f.x, y: f.y });
  const choices = scopes
    .map(
      (s, i) =>
        `<option value="${i}" ${s.scope === f.scope && s.optionId === f.optionId && s.to === f.to ? 'selected' : ''}>${esc(scopeLabel(s))}</option>`
    )
    .join('');
  const editing = f.id === 'legacy' || [...a.feedback, ...review.feedback].some((item) => item.id === f.id);
  const heading = f.revision
    ? (q.options.length > 1 ? 'Reject all and request changes' : 'Request changes')
    : editing ? 'Edit feedback' : '';
  $('composer').innerHTML = `
    ${heading ? '<strong>' + heading + '</strong>' : ''}
    ${f.revision ? '' : `<div class="scope"><span id="scope-icon"></span>
      <select name="scope" id="scope" aria-label="Applies to">${choices}</select>${icon('down')}</div>`}
    <textarea id="message" name="message" rows="4" maxlength="20000" aria-label="Feedback text"></textarea>
    ${f.revision ? '' : `<label class="request-toggle" for="request">
      <input type="checkbox" id="request" name="request" aria-describedby="feedback-hint" ${f.kind === 'request' ? 'checked' : ''}>
      Request a change <small>(optional)</small></label>
      <small id="feedback-hint">Your agent acts on every note, even if you approve.</small>`}
    <div class="row save-note">${btn('discard', 'Cancel')}<span class="grow"></span>
    ${btn('store', 'Save', '', sendKey, 'primary', 'id="store"')}</div>`;
  $('message').value = f.text;
  $('store').disabled = !f.text.trim();
  function updateKind() {
    const request = f.kind === 'request';
    $('message').placeholder = request ? 'What should change?' : 'What should we address?';
    const label = request ? 'Save request' : 'Save note';
    $('store').querySelector('span').textContent = label;
    $('store').setAttribute('aria-label', label);
    $('store').title = label + ' (' + sendKey + ')';
  }
  updateKind();
  $('message').oninput = (e) => {
    f.text = e.target.value;
    $('store').disabled = !f.text.trim();
    persist(160);
  };
  if (f.revision) return;
  $('request').onchange = (e) => {
    f.kind = e.target.checked ? 'request' : 'comment';
    updateKind();
    persist();
  };
  function updateScope() {
    $('scope-icon').innerHTML = icon({ point: 'pin', flow: 'list', transition: 'right' }[f.scope] || 'focus');
    $('scope').title = f.scope === 'point' ? scopeLabel(f) + ' · ' + pinLocation(f) : scopeLabel(f);
  }
  updateScope();
  $('scope').onchange = (e) => {
    const wasPin = f.scope === 'point';
    const next = scopes[Number(e.target.value)];
    for (const field of ['optionId', 'x', 'y', 'to', 'artboardId']) delete f[field];
    Object.assign(f, next);
    updateScope();
    if (wasPin || next.scope === 'point') renderCanvas();
    persist();
  };
}
function startDraft(kind, scope = 'screen', extra = {}) {
  if (review.draft) return resumeDraft();
  if (version === 'before') {
    version = 'current';
    draw();
  }
  keepNotesOpen = notesOpen;
  if (!notesOpen) lastFocus = remember();
  review.draft = { id: crypto.randomUUID(), screenId: review.currentId, kind, scope, text: '', ...extra };
  resumeDraft();
  persist();
}
function resumeDraft() {
  playback.pause();
  if (document.body.classList.contains('clean')) clean(false);
  notesOpen = true;
  activePin = review.draft.scope === 'point' ? review.draft.id : null;
  mobileRail = false;
  renderRail();
  renderActions();
  renderNotes();
  if (review.draft.scope === 'point') {
    index = qNow().options.findIndex((o) => o.id === review.draft.optionId);
    version = 'current';
    renderHeading();
    renderOptions();
    renderCanvas();
  } else $('canvas').querySelector('.pin.selected')?.classList.remove('selected');
  $('message').focus({ preventScroll: true });
}
function removeFeedback(id) {
  const a = answer();
  if (activePin === id) activePin = null;
  for (const list of [a.feedback, review.feedback]) {
    const i = list.findIndex((item) => item.id === id);
    if (i >= 0) list.splice(i, 1);
  }
  if (!changes(a) && a.decision === 'approve-with-changes') a.decision = 'approved';
}
function finishDraft(save, close = false) {
  const f = review.draft;
  if (save && !f.text.trim()) return resumeDraft();
  if (f.revision) {
    if (save) {
      delete answer().carried;
      answer().pick = null;
      answer().decision = qNow().options.length > 1 ? 'rejected' : 'pending';
    }
    delete f.revision;
  }
  if (save) {
    const { screenId, ...item } = f;
    const a = answer();
    const list = item.scope === 'flow' ? review.feedback : a.feedback;
    const existing = list.findIndex((saved) => saved.id === item.id);
    if (existing >= 0) list[existing] = item;
    else {
      removeFeedback(f.id);
      list.push(item);
    }
    if (f.id === 'legacy') a.note = '';
    if (!changes(a) && a.decision === 'approve-with-changes') a.decision = 'approved';
    if (item.scope !== 'flow' && item.kind === 'request' && a.decision.startsWith('approve')) {
      delete a.carried;
      a.decision = 'pending';
    }
    $('announce').textContent = kindLabel(item) + ' saved';
  }
  delete review.draft;
  notesOpen = keepNotesOpen && !close;
  keepNotesOpen = false;
  activePin = notesOpen && answer().feedback.some((item) => item.id === f.id && item.scope === 'point')
    ? f.id : null;
  draw(notesOpen ? 'note' : lastFocus);
  if (returnToSummary) {
    returnToSummary = false;
    openSummary();
    $('summary').querySelector('[data-do="flow"]').focus();
  }
  persist();
}
function closeNotes() {
  if (review.draft) return finishDraft(!!review.draft.text.trim(), true);
  notesOpen = false;
  activePin = null;
  draw(lastFocus);
}
function revealActivePin() {
  const marker = $('canvas').querySelector('.sheet:not(.pending) .pin.selected');
  if (!marker) return;
  const box = marker.closest('.viewport').getBoundingClientRect();
  const rect = marker.getBoundingClientRect();
  if (rect.left < box.left || rect.right > box.right || rect.top < box.top || rect.bottom > box.bottom)
    marker.scrollIntoView({ block: 'center', inline: 'center' });
}
function showPin(i, locate) {
  const f = answer().feedback[i];
  if (!locate && activePin === f.id && notesOpen) return closeNotes();
  if (document.body.classList.contains('clean')) clean(false);
  activePin = f.id;
  index = qNow().options.findIndex((o) => o.id === f.optionId);
  if (version === 'before' || !option().previous) version = 'current';
  lastFocus = 'showPin:' + i;
  notesOpen = !locate || !narrow.matches;
  mobileRail = false;
  draw(locate ? lastFocus : 'edit:' + i);
  $('announce').textContent = kindLabel(f) + '. ' + f.text;
}
function startPin() {
  if (review.draft) return resumeDraft();
  if (document.body.classList.contains('clean')) clean(false);
  if (pin) {
    pin = null;
    draw();
    return;
  }
  notesOpen = false;
  activePin = null;
  if (version === 'before') version = 'current';
  draw('main');
  const v = views[pane];
  const r = v.frame.getBoundingClientRect(),
    box = v.box.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const bound = (n) => Math.max(0, Math.min(1, n));
  pin = {
    x: bound((box.left + box.width / 2 - r.left) / r.width),
    y: bound((box.top + box.height / 2 - r.top) / r.height),
  };
  draw('main');
}
function placePin() {
  if (!pin) return;
  const point = pin;
  pin = null;
  draw('main');
  startDraft('comment', 'point', { optionId: option().id, ...point });
}
function revise() {
  const a = answer();
  if (['revise', 'rejected'].includes(a.decision)) {
    a.decision = 'pending';
    draw();
    persist();
  } else {
    startDraft('request', 'screen', { revision: true });
  }
}
function openSummary() {
  if (review.draft) return resumeDraft();
  if (document.body.classList.contains('clean')) clean(false);
  pin = null;
  outcome = '';
  acknowledged = false;
  summary = true;
  notesOpen = false;
  $('notes').inert = true;
  activePin = null;
  views = [];
  playback.mount([]);
  draw();
  $('summary').scrollTop = 0;
  $('summary').focus();
}
function renderSummary() {
  const items = graph.order.map((id) => answers.get(id));
  const pending = approvalIssues(items, graph);
  const unseen = items.filter(needsViewing);
  const carried = items.filter((a) => a.carried).length;
  const viewed = items.length - carried - unseen.length;
  const progress = [
    carried && carried + ' approved earlier',
    carried < items.length && viewed + ' of ' + (items.length - carried) + ' screens viewed',
    items.filter((a) => a.flagged).length + ' flagged',
  ].filter(Boolean).join(' · ');
  const requests = items.some(changes) || review.feedback.some((f) => f.kind === 'request');
  const approval = requests ? 'approve-with-changes' : 'approved';
  const lines = items
    .map((a, i) => {
      const q = graph.byId.get(a.id);
      const [status, color, symbol] = stateOf(a, false);
      const picked = q.options.find((o) => o.id === a.pick);
      return `<div class="entry"><button class="line" data-do="go:${i}">${thumb(q, a)}
      <span class="grow">${q.section ? '<small>' + esc(q.section) + ' / </small>' : ''}${esc(q.title)}
      ${picked ? '<br><small>' + esc(picked.label) + '</small>' : ''}</span>
      <span class="status row ${color}">${icon(symbol)}${esc(status)}</span>${icon('right')}</button>
      ${a.note ? '<p>' + esc(a.note) + '</p>' : ''}
      ${feedbackSummary(a, q)}</div>`;
    })
    .join('');
  const choice = (id, label, disabled) =>
    `<label><input type="radio" name="outcome" value="${id}" ${disabled ? 'disabled' : ''} ${outcome === id ? 'checked' : ''}>${label}</label>`;
  const jumpToFirst = (list, label) => list.length
    ? btn('go:' + (graph.edges.get(list[0].id).number - 1), label + ' · ' + list.length, 'right', '', 'outline')
    : '';
  $('summary').innerHTML = `<div class="report">
    <div class="row wrap report-header">
      <div class="grow"><h1>Review summary</h1><p class="muted">${progress}</p></div>
      ${jumpToFirst(pending, 'Needs attention')}${jumpToFirst(unseen, 'Unseen')}
      <small class="muted">1 Approve · 2 Revise · 3 Feedback · ${esc(sendKey)} Send</small>
    </div>
    <div class="box list">${lines}</div>
    <div class="row"><h2 class="grow">Flow feedback</h2>${btn('flow', 'Add feedback', 'plus', 'N', 'outline')}</div>
    ${
      review.feedback.length
        ? '<div class="box">' +
          review.feedback.map((f) => '<p><b>' + kindLabel(f) + '</b> — ' + esc(f.text) + '</p>').join('') +
          btn('manageFlow', 'Edit feedback', 'edit') +
          '</div>'
        : ''
    }
    <div class="box"><h2 style="margin-top:0">What happens next?</h2>
      ${pending.length ? '<p class="warn">Resolve flags, revision requests and outstanding choices before approval. Check ' + esc(pending.map((a) => graph.byId.get(a.id).title).join(', ')) + '.</p>' : ''}
      ${unseen.length ? '<p class="warn">Unseen · ' + esc(unseen.map((a) => graph.byId.get(a.id).title).join(', ')) + '</p>' : ''}
      <div class="outcomes">
        ${choice(approval, requests ? '1  Approve designs with requested changes' : '1  Approve these designs', pending.length)}
        ${unseen.length && !pending.length ? '<label><input type="checkbox" id="ack">U  Include unseen screens in my approval</label>' : ''}
        ${choice('revise', '2  Revise and show me again')}
        ${choice('feedback', '3  Send feedback and keep approval open')}
      </div>
      <div class="row wrap"><span class="muted grow">Your agent acts on every note and pin, even if you approve. New choices and flows come back for review.</span>
        ${btn('submit', 'Send review', 'check', sendKey, 'primary', 'id="send" disabled')}</div>
    </div></div>`;
  function update() {
    outcome = $('summary').querySelector('input[name=outcome]:checked')?.value || '';
    acknowledged = !!$('ack')?.checked;
    $('send').disabled =
      !outcome || (outcome === approval && (pending.length > 0 || (unseen.length && !acknowledged)));
  }
  $('summary').onchange = update;
  update();
}

const shortcuts = [
  [
    'Navigate',
    [
      ['←  →', 'Previous / next visible screen'],
      ['U', 'Switch between To review and All in a linked round'],
      ['G', 'Jump by screen, section or number'],
      ['T', 'Toggle screen list'],
      ['L / J', 'Flag / next flagged'],
      [',  .', 'Previous / next update'],
    ],
  ],
  [
    'Decide',
    [
      ['1–9', 'Preview an alternative'],
      ['[  ]', 'Preview previous / next alternative'],
      ['A', 'Select / deselect alternative or toggle screen approval'],
      ['X', 'Request revision or reject all / undo'],
      ['M', 'Reveal or hide recommendation'],
    ],
  ],
  [
    'Inspect',
    [
      ['Space', 'Distraction-free view'],
      ['V', 'Cycle layouts'],
      ['B / I', 'Show all alternatives / focus next pane'],
      ['O', 'Open in Paper'],
      ['D', 'Cycle Updated, Original and Compare'],
      ['Y', 'Synchronize scrolling and zoom'],
      ['+  −', 'Zoom design'],
      ['0 / F / Z', 'Fit / fit width / actual size'],
      ['Shift + arrows', 'Pan design'],
    ],
  ],
  [
    'Animations',
    [
      ['K / Shift K', 'Play or pause / replay'],
      ['Shift A / Shift L', 'Toggle autoplay on open / loop playback'],
      ['{ } / S', 'Step by frame / change speed'],
      ['←  →', 'Step one frame on the timeline'],
      ['Home / End', 'First / last frame on the timeline'],
    ],
  ],
  [
    'Feedback',
    [
      ['C', 'Show feedback and previous notes'],
      ['N', 'New note or change request'],
      ['P', 'Pin to design'],
      ['W A S D', 'Move pin · Shift for fine steps'],
      ['Enter', 'Place pin'],
      ['Esc', 'Save draft and close / exit view'],
      ['R', 'Review summary'],
      ['1 / 2 / 3', 'In summary, approve / revise / feedback only'],
      ['U', 'In summary, include unseen screens in approval'],
      ['J / I', 'In summary, first blocker / first unseen screen'],
      ['⌘ / Ctrl + Enter', 'Save feedback or send chosen outcome'],
      ['?', 'Keyboard shortcuts'],
    ],
  ],
];
function modal(title, html) {
  const d = $('dialog');
  modalReturn = remember();
  d.innerHTML =
    '<div class="section row"><h2 id="dialog-title">' +
    esc(title) +
    '</h2>' +
    ib('dismiss', 'Close', 'close', 'Esc') +
    '</div>' +
    html;
  d.showModal();
  (d.querySelector('input, .menu button') || d.querySelector('button')).focus();
}
function menu(title, entries) {
  modal(
    title,
    '<div class="menu">' +
      entries.map(([action, name, symbol, shortcut]) => btn(action, name, symbol, shortcut)).join('') +
      '</div>'
  );
}
function jump() {
  const list = graph.order.map((id, i) => {
    const q = graph.byId.get(id);
    return btn(
      'go:' + i,
      i + 1 + '. ' + (q.section ? q.section + ' / ' : '') + q.title,
      answers.get(id).flagged ? 'flag' : ''
    );
  });
  modal(
    deck.linked ? 'Jump to screen · All' : 'Jump to screen',
    '<input type="search" id="query" name="query" aria-label="Screen, section or number" placeholder="Find a screen, section or number…"><div class="menu" id="results"></div>'
  );
  const query = $('query');
  function search() {
    const value = query.value.toLowerCase().trim();
    $('results').innerHTML =
      list
        .filter((_, i) => {
          const q = graph.byId.get(graph.order[i]);
          return (
            q.title.toLowerCase().includes(value) ||
            q.section.toLowerCase().includes(value) ||
            String(i + 1) === value
          );
        })
        .join('') || '<p class="empty">No matching screens</p>';
  }
  query.oninput = search;
  query.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const number = Number(query.value.trim());
      const match = $('results').querySelector('[data-do="go:' + (number - 1) + '"]');
      (match || $('results').querySelector('button'))?.click();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      $('results').querySelector('button')?.focus();
    }
  };
  $('results').onkeydown = (e) => {
    if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'ArrowUp') (e.target.previousElementSibling || query).focus();
    else e.target.nextElementSibling?.focus();
  };
  search();
}
function setLayout(mode) {
  settings.layout = mode;
  layoutOverride = null;
  version = 'current';
  prefs();
  draw();
}
function doAction(action) {
  if (busy || done || !action) return;
  const [cmd, arg] = action.split(':'),
    i = Number(arg);
  if (cmd === 'motion') {
    if (!pin && !review.draft) playback.action(arg);
    return;
  }
  if (
    review.draft &&
    !['closeNotes', 'notes', 'discard', 'store', 'help', 'save'].includes(cmd)
  )
    return resumeDraft();
  if (
    pin &&
    ![
      'cancelPin',
      'pin',
      'place',
      'fit',
      'width',
      'actual',
      'in',
      'out',
      'double',
      'zoom',
      'save',
      'help',
      'prev',
      'next',
    ].includes(cmd)
  ) {
    pin = null;
    draw();
  }
  const a = answer(),
    q = qNow();
  switch (cmd) {
    case 'save':
      persist();
      break;
    case 'help':
      modal(
        'Keyboard shortcuts',
        shortcuts
          .map(
            ([title, rows]) =>
              '<h3 class="eyebrow">' +
              title +
              '</h3>' +
              rows
                .map(([k, t]) => '<div class="row"><span class="grow">' + t + '</span>' + key(k) + '</div>')
                .join('')
          )
          .join('')
      );
      break;
    case 'rail':
      if (narrow.matches) mobileRail = !mobileRail;
      else {
        settings.sidebar = !settings.sidebar;
        prefs();
      }
      renderHeader();
      renderRail();
      restore('rail');
      if (mobileRail) $('rail').querySelector('[aria-current]').focus();
      break;
    case 'counter':
    case 'jump':
      jump();
      break;
    case 'go':
      go(graph.order[i]);
      break;
    case 'focusReview':
    case 'fullFlow':
      setFullFlow(cmd === 'fullFlow');
      break;
    case 'prev':
      go(navigation().back);
      break;
    case 'next': {
      const next = navigation().next;
      next ? go(next) : openSummary();
      break;
    }
    case 'changed':
      cycle(changedIds);
      break;
    case 'earlier':
      cycle(changedIds, -1);
      break;
    case 'flagged':
      cycle(graph.order.filter((id) => answers.get(id).flagged));
      break;
    case 'previewNext':
      preview((index + 1) % q.options.length);
      break;
    case 'previewPrev':
      preview((index + q.options.length - 1) % q.options.length);
      break;
    case 'preview':
      preview(i);
      break;
    case 'select':
      toggleSelection(i);
      break;
    case 'showAll':
      version = 'current';
      layoutOverride = null;
      if (layoutMode() === 'focus') layoutOverride = $('main').clientWidth < 760 ? 'grid' : 'split';
      draw('main');
      break;
    case 'approve':
      approve();
      break;
    case 'revise':
      revise();
      break;
    case 'flag':
      a.flagged = !a.flagged;
      if (a.carried && !a.flagged) review.fullFlow = true;
      draw();
      persist();
      break;
    case 'recommend':
      if (document.body.classList.contains('clean')) clean(false);
      reveal = !reveal;
      draw();
      break;
    case 'clean':
      clean(!document.body.classList.contains('clean'));
      break;
    case 'layouts':
      menu('Comparison layout', [
        ['layout:auto', 'Automatic', 'star'],
        ['layout:focus', 'Focus', 'focus'],
        ['layout:split', 'Side by side', 'split'],
        ['layout:grid', 'Grid', 'grid'],
      ]);
      break;
    case 'layout':
      setLayout(arg);
      break;
    case 'cycleLayout':
      if (q.options.length > 1) setLayout({ focus: 'split', split: 'grid', grid: 'focus' }[layoutMode()]);
      break;
    case 'after':
      version = 'current';
      draw();
      break;
    case 'version':
    case 'versions':
      if (option().previous) {
        version = arg || { current: 'before', before: 'both', both: 'current' }[version];
        draw();
      }
      break;
    case 'sync': {
      const pos = views[pane].pos;
      settings.sync = !settings.sync;
      positions.clear();
      for (const v of views) Object.assign(positionFor(v.i, v.before), pos);
      prefs();
      draw();
      break;
    }
    case 'zoom':
      menu('Zoom', [
        ['fit', 'Fit design', '', '0'],
        ['width', 'Fit width', '', 'F'],
        ['actual', 'Actual size', '', 'Z'],
        ['double', '200%'],
      ]);
      break;
    case 'in':
    case 'out':
    case 'fit':
    case 'width':
      zoom(cmd);
      break;
    case 'actual':
      zoom(1);
      break;
    case 'double':
      zoom(2);
      break;
    case 'pin':
      startPin();
      break;
    case 'showPin':
    case 'locate':
      showPin(i, cmd === 'locate');
      break;
    case 'priorPin': {
      activePin = q.history[i];
      const target = priorPinTarget(activePin);
      index = target.index;
      version = target.before ? 'before' : 'current';
      if (narrow.matches) notesOpen = false;
      draw(notesOpen ? action : 'main');
      break;
    }
    case 'place':
      placePin();
      break;
    case 'cancelPin':
      pin = null;
      draw('main');
      break;
    case 'closeNotes':
      closeNotes();
      break;
    case 'notes':
      if (notesOpen) return closeNotes();
      if (document.body.classList.contains('clean')) clean(false);
      if (!a.feedback.length && !a.note && !hasHistory(q) && !review.feedback.length)
        return startDraft('comment');
      lastFocus = remember();
      notesOpen = true;
      mobileRail = false;
      renderActions();
      renderRail();
      renderNotes();
      restore('note');
      break;
    case 'note':
      startDraft('comment');
      break;
    case 'flow':
    case 'manageFlow':
      go(review.currentId);
      if (cmd === 'flow') {
        returnToSummary = true;
        startDraft('comment', 'flow');
      } else doAction('notes');
      break;
    case 'store':
      finishDraft(true);
      break;
    case 'discard':
      finishDraft(false);
      break;
    case 'oldNote':
      startDraft('request', 'screen', { id: 'legacy', text: a.note });
      break;
    case 'edit':
    case 'editFlow': {
      const f = (cmd === 'edit' ? a.feedback : review.feedback)[i];
      startDraft(f.kind, f.scope, f);
      break;
    }
    case 'del':
    case 'delFlow': {
      const f = (cmd === 'del' ? a.feedback : review.feedback)[i];
      removeFeedback(f.id);
      draw('note');
      $('announce').textContent = kindLabel(f) + ' removed';
      persist();
      break;
    }
    case 'summary':
      openSummary();
      break;
    case 'back':
      go(review.currentId);
      break;
    case 'submit':
      submit();
      break;
  }
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-do]');
  if (!el) return;
  const action = el.dataset.do;
  if (el.closest('dialog')) {
    $('dialog').close();
    if (action === 'dismiss') {
      restore(modalReturn);
      return;
    }
  }
  doAction(action);
});
// Some Mac web views omit buttons from the native tab sequence. Keep all
// controls in reach, and confine tabbing to an open modal or feedback editor.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || !deck || done || busy) return;
  const container = $('dialog').open
    ? $('dialog')
    : review.draft
      ? $('notes')
      : mobileRail
        ? $('rail')
        : document;
  if (!container) return;
  const controls = [
    ...container.querySelectorAll('button,a[href],input,textarea,select,[tabindex="0"]'),
  ].filter((el) => !el.disabled && el.getClientRects().length && !el.closest('[inert]'));
  if (!controls.length) return;
  const i = controls.indexOf(document.activeElement);
  e.preventDefault();
  controls[i < 0 ? (e.shiftKey ? controls.length-1 : 0) : (i + (e.shiftKey ? -1 : 1) + controls.length) % controls.length].focus();
});
document.addEventListener('keydown', (e) => {
  if (!deck || busy || done || e.isComposing || e.defaultPrevented) return;
  const k = e.key.toLowerCase();
  if ($('dialog').open) {
    if ($('autoplay') && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && (k === 'a' || k === 'l')) {
      e.preventDefault();
      if (!e.repeat) playback.action(k === 'a' ? 'autoplay' : 'looping');
    }
    return;
  }
  if ((e.ctrlKey || e.metaKey) && k === 'enter') {
    e.preventDefault();
    if (review.draft) finishDraft(true);
    else if (summary) submit();
    return;
  }
  if (review.draft && (e.ctrlKey || e.metaKey) && (k === 'escape' || (k === 'x' && e.shiftKey))) {
    e.preventDefault();
    if (!e.repeat) {
      if (k === 'escape') doAction('discard');
      else $('request')?.click();
    }
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (summary && ['1','2','3','u'].includes(k)) {
    e.preventDefault();
    if (e.repeat) return;
    const option = k === 'u' ? $('ack') : $('summary').querySelectorAll('input[name=outcome]')[Number(k)-1];
    if (option && !option.disabled) {
      option.click();
      option.scrollIntoView({block:'center'});
    }
    return;
  }
  if (k === 'escape') {
    e.preventDefault();
    if (pin) doAction('cancelPin');
    else if (notesOpen) closeNotes();
    else if (summary) go(review.currentId);
    else if (mobileRail) doAction('rail');
    else if (document.body.classList.contains('clean')) clean(false);
    else if (version !== 'current') {
      version = 'current';
      draw();
    } else if (layoutOverride) {
      layoutOverride = null;
      draw('main');
    }
    return;
  }
  const timeline = e.target === $('timeline');
  if ((!timeline && e.target.closest?.('input,select,textarea,[contenteditable]')) || review.draft) return;
  if (!pin && e.shiftKey && (k === 'a' || k === 'l')) {
    e.preventDefault();
    if (!summary && !e.repeat && playback.available()) playback.action(k === 'a' ? 'autoplay' : 'looping');
    return;
  }
  if (!summary && !pin && ['k','s','{','}'].includes(k) && playback.available()) {
    e.preventDefault();
    if (!e.repeat || ['{','}'].includes(k)) playback.action({
      k:e.shiftKey ? 'replay' : 'play', s:'speed', '{':'back', '}':'next',
    }[k]);
    return;
  }
  if (!pin && k === 'i' && !summary && views.length > 1) {
    e.preventDefault();
    views[(pane + (e.shiftKey ? -1 : 1) + views.length) % views.length].box.focus();
    return;
  }
  if (!pin && !summary && k === 'o') {
    e.preventDefault();
    if (!e.repeat) $('actions').querySelector('a[href]')?.click();
    return;
  }
  if (summary && (k === 'j' || k === 'i')) {
    e.preventDefault();
    const items = graph.order.map(id => answers.get(id));
    const first = k === 'j' ? approvalIssues(items,graph)[0] : items.find(needsViewing);
    if (first) go(first.id);
    return;
  }
  if (timeline && !e.shiftKey && (k.startsWith('arrow') || ['home','end','pageup','pagedown','enter'].includes(k))) return;
  if ([' ', 'enter'].includes(k) && e.target.closest?.('button,a')) return;
  if (pin && ['w', 'a', 's', 'd', 'enter'].includes(k)) {
    e.preventDefault();
    if (k === 'enter') return placePin();
    const axis = ['w', 's'].includes(k) ? 'y' : 'x';
    const pixels = axis === 'y' ? views[pane].frame.offsetHeight : views[pane].frame.offsetWidth;
    pin[axis] = Math.max(
      0,
      Math.min(1, pin[axis] + ((['a', 'w'].includes(k) ? -1 : 1) * (e.shiftKey ? 1 : 12)) / pixels)
    );
    placeCursor();
    return;
  }
  if (!summary && e.shiftKey && k.startsWith('arrow')) {
    e.preventDefault();
    views[pane].box.scrollBy(
      { arrowleft: -90, arrowright: 90 }[k] || 0,
      { arrowup: -90, arrowdown: 90 }[k] || 0
    );
    return;
  }
  const action = summary
    ? { n: 'flow', r: 'back', '?': 'help', arrowleft: 'back' }[k]
    : {
        arrowleft: 'prev',
        arrowright: 'next',
        enter: 'next',
        t: 'rail',
        g: 'jump',
        u: review.fullFlow ? 'focusReview' : 'fullFlow',
        l: 'flag',
        j: 'flagged',
        ',': 'earlier',
        '.': 'changed',
        a: qNow().options.length > 1 ? 'select:' + index : 'approve',
        x: 'revise',
        m: 'recommend',
        ' ': 'clean',
        v: 'cycleLayout',
        b: qNow().options.length > 1 ? 'showAll' : null,
        d: 'versions',
        y: 'sync',
        '+': 'in',
        '=': 'in',
        '-': 'out',
        0: 'fit',
        f: 'width',
        z: 'actual',
        c: 'notes',
        n: 'note',
        p: 'pin',
        r: 'summary',
        '?': 'help',
      }[k];
  if (!summary && !pin && (k === '[' || k === ']')) {
    e.preventDefault();
    const count = qNow().options.length;
    return preview((index + (k === '[' ? -1 : 1) + count) % count);
  }
  if (!summary && /^[1-9]$/.test(k)) {
    e.preventDefault();
    return preview(Number(k) - 1);
  }
  if (action) {
    e.preventDefault();
    if (e.repeat && !['prev', 'next', 'in', 'out'].includes(action)) return;
    if (pin && !['prev', 'next', 'in', 'out', 'fit', 'width', 'actual', 'pin', 'help'].includes(action))
      return;
    doAction(action);
  }
});
narrow.addEventListener('change', () => {
  if (deck && !done && !summary) renderRail();
});
async function init() {
  const data = await api('state');
  deck = data.deck;
  graph = routes(deck.questions);
  changedIds = graph.order.filter((id) => graph.byId.get(id).changed);
  document.title = deck.title + ' · Pick Design';
  answers = new Map(data.answers.map((a) => [a.id, data.review ? a : freshAnswer(graph.byId.get(a.id), a)]));
  const first = graph.order.find((id) => !answers.get(id).seen);
  review = data.review || { currentId: changedIds[0] || first || graph.order[0], feedback: [] };
  settings = { sidebar: true, layout: 'auto', sync: true, looping: true, ...data.layout };
  const hash = /^#q=(\d+)$/.exec(location.hash);
  if (hash && !review.draft) review.currentId = graph.order[Number(hash[1]) - 1] || review.currentId;
  if (deck.linked) review.fullFlow = !!review.fullFlow || !visibleOrder().includes(review.currentId);
  index = startingOption(qNow(), answer());
  draw('main');
  if (review.draft) resumeDraft();
  else if (location.hash === '#summary') openSummary();
}
init().catch((err) => error('Could not open this review. ' + err.message));
