import { countLimits, recommendations, suggestions, sameModel, sameTarget, targetProblem } from './options.mjs';
import { openChoices } from './choices.mjs';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const paths = {
  build: 'm8 6-6 6 6 6m8-12 6 6-6 6m-3-14-2 16',
  review: 'm12 2 8 3v6q0 7-8 11-8-4-8-11V5z m-4 10 3 3 5-6',
  navigate: 'M21 3 3 10l8 3 3 8z M11 13 21 3',
  research: 'M20 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M17 16l5 6 M8 12v-2m4 2V7m4 5V9',
  limits: 'M3 6h4m4 0h10M3 12h11m4 0h3M3 18h5m4 0h9 M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M12 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  summary: 'M3 6l1.7 1.7L8 4m-5 8 1.7 1.7L8 10m-5 8 1.7 1.7L8 16 M12 6h9m-9 6h9m-9 6h9',
  check: 'm4 12 5 5 11-11', close: 'm6 6 12 12M6 18 18 6',
  next: 'M4 12h16m-7-7 7 7-7 7', back: 'M20 12H4m7-7-7 7 7 7',
  up: 'M12 20V4M5 11l7-7 7 7', down: 'M12 4v16m-7-7 7 7 7-7',
  expand: 'm7 10 5 5 5-5', plus: 'M5 12h14M12 5v14',
  sparkle: 'M10 3q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9ZM19 2v6m-3-3h6',
  search: 'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  model: 'm12 2 9 5v10l-9 5-9-5V7zm-9 5 9 5 9-5m-9 5v10',
  edit: 'M4 16 17 3l4 4-13 13-5 1zM14 6l4 4',
  lock: 'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
function mark(t) {
  if (!t) return icon('model');
  if (t.model.startsWith('gemini-')) return '<span class="gemini" aria-hidden="true"></span>';
  if (t.model.startsWith('claude-')) return `<svg class="claude" viewBox="0 0 24 24" aria-hidden="true">${Array.from({ length: 12 }, (_, i) =>
    `<path transform="rotate(${30 * i} 12 12)" d="M11.4 12 10 1 12.7 .5 12.8 12Z"/>`).join('')}</svg>`;
  if (t.model.startsWith('gpt-')) return `<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none" stroke-width="1.75" stroke-linejoin="round">${Array.from({ length: 6 }, (_, i) =>
    `<path transform="rotate(${60 * i} 12 12)" d="M8.5 14V6.8a5.6 5.6 0 0 1 10.7-.3M8.5 10l6.1-3.5"/>`).join('')}</svg>`;
  return icon('model');
}
const providers = { claudeAgent: 'Claude Code', antigravity: 'Antigravity', codex: 'Codex' };
const providerName = id => Object.hasOwn(providers, id) ? providers[id] : id;
const levelName = s => s === 'xhigh' ? 'Extra high' : s[0].toUpperCase() + s.slice(1);
const roleInfo = {
  buildTicketsOrchestrate: ['Orchestrator', 'Coordinates tickets and assigns work to builders.'],
  buildTicketsAdvisor: ['Advisor', 'Answers questions that come up during a build.'],
  build: ['Builder', 'Writes and tests code for each ticket.'],
  review: ['Code reviewers', 'Each reviewer checks the same changes independently.'],
  structuralReview: ['Structural review', 'Only the first reviewer runs. The next takes over if a quota or rate limit is reached.'],
  navigatorOrchestrate: ['Navigator', 'Plans the route and coordinates sessions.'],
  navigatorSession: ['Session lead', 'Runs individual design, prototype and planning sessions.'],
  design: ['Design worker', 'Draws screens and flows in Paper.'],
  research: ['Researchers', 'Each researcher investigates the same question independently.'],
  researchOrchestrate: ['Your panel lead', 'Combines findings when you start a research panel.'],
  researchOrchestrateAuto: ['Automatic panel lead', 'Combines findings when another skill starts a panel.'],
  queueMode: ['Heavy checks', 'Applies across projects as soon as you save. Running checks finish normally.'],
  maxBuilders: ['Parallel builders', 'How many tickets can be built at once.'],
  maxSessions: ['Parallel sessions', 'How many sessions and workers Navigator can run at once.'],
};
const sections = [
  ['Build tickets', 'build', ['buildTicketsOrchestrate', 'buildTicketsAdvisor', 'build']],
  ['Code review', 'review', ['review', 'structuralReview']],
  ['Navigator & design', 'navigate', ['navigatorOrchestrate', 'navigatorSession', 'design']],
  ['Research panel', 'research', ['research', 'researchOrchestrate', 'researchOrchestrateAuto']],
  ['Workload limits', 'limits', ['queueMode', 'maxBuilders', 'maxSessions']],
  ['Review & save', 'summary', []],
];
const multiple = key => ['review', 'research', 'structuralReview'].includes(key);
const isCount = key => Object.hasOwn(countLimits, key);
const isLimit = key => isCount(key) || key === 'queueMode';
const modes = { auto: 'Automatic', conservative: 'Conservative' };
const asList = value => value == null ? [] : [value].flat();
const equal = (a, b) => {
  if (!a || !b || typeof a !== 'object') return a === b;
  return asList(a).length === asList(b).length && asList(a).every((m, i) => sameTarget(m, asList(b)[i]));
};

let keys, values, invalid, machine, options, recommended, models, live, revision, draft, steps, last, backup;
let step = 0, returning = false, busy = false;
const changed = key => !equal(draft[key], values[key]);
const changes = () => keys.filter(changed);
const known = t => t && models.find(m => sameModel(m, t));
function name(t) {
  const m = known(t);
  if (!m) return t.model;
  return models.some(o => o.label === m.label && o.provider !== m.provider)
    ? m.label + ' · ' + providerName(m.provider) : m.label;
}
const label = t => name(t) + ' · ' + levelName(t.level);
const button = (action, text, cls = 'quiet', attrs = '') =>
  `<button class="${cls}" data-action="${action}" ${attrs}>${text}</button>`;
const compact = (action, symbol, text) => button(action, icon(symbol), 'icon', `title="${text}" aria-label="${text}"`);
function warning(message) {
  $('error').hidden = !message;
  $('error').textContent = message;
}

async function request(path, payload) {
  const res = await fetch('/' + path, {
    method: payload ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Rafpot-Session': location.hash.slice(1) },
    body: payload && JSON.stringify({ revision, ...payload }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not reach preferences.');
  return data;
}

async function watch() {
  try {
    const { status } = await request('watch', {});
    if (status === 'expired') warning('This session expired. Open /rafpot-preferences again.');
    if (status === 'replaced') warning('A newer tab is editing these preferences. Use that tab to save.');
  } catch {
    if (!busy && !$('shell').hidden) warning('Connection lost. Reopen /rafpot-preferences to continue.');
  }
}

async function finish(cancel) {
  if (busy || (!cancel && (step !== last || keys.some(k => !draft[k])))) return;
  busy = $('shell').inert = true;
  try {
    const result = await request(cancel ? 'cancel' : 'save', cancel ? {} : {
      changes: Object.fromEntries(changes().map(k => [k, draft[k]])),
    });
    $('shell').hidden = true;
    $('result').hidden = false;
    const title = cancel ? 'Setup cancelled' : result.saved.length ? 'Preferences saved' : 'Preferences confirmed';
    const detail = cancel || !result.saved.length ? 'No settings were changed.'
      : result.saved.includes('queueMode') ? 'Your new limit applies to waiting checks. Running checks will finish normally.'
      : 'These are your defaults for new runs on this device.';
    $('result').innerHTML = `${icon(cancel ? 'close' : 'check')}<h1>${title}</h1><p>${detail} You can close this tab.</p>`;
    history.replaceState(null, '', '/');
  } catch (err) {
    busy = $('shell').inert = false;
    warning(err.message);
  }
}

function effortLabel(level, levels) {
  const index = levels?.indexOf(level) ?? -1;
  const text = `<span class="clip">${esc(levelName(level))}</span>`;
  if (index < 0 || levels.length > 8) return text;
  const bars = levels.map((_, i) => {
    const x = 1.5 + i * 16 / Math.max(levels.length - 1, 1);
    const y = 11 - i * 9 / Math.max(levels.length - 1, 1);
    return `<path class="${i <= index ? 'filled' : ''}" d="M${x} 14V${y}"/>`;
  });
  return `<svg class="bars" aria-hidden="true" viewBox="0 0 19 16" stroke-width="${levels.length > 5 ? 1.9 : 2.7}" stroke-linecap="round">${bars.join('')}</svg>` + text;
}

function effortControl(t, id, title) {
  const content = effortLabel(t.level, known(t)?.levels) + icon('expand');
  if (!known(t)) return button('custom:' + id, content, 'field effort', `aria-label="${title} reasoning, ${esc(t.level)}"`);
  return button('effort:' + id, content, 'field effort',
    `role="combobox" aria-expanded="false" aria-haspopup="listbox" aria-label="${title} reasoning, ${esc(levelName(t.level))}"`);
}

function modelRow(key, t, index, list) {
  const id = key + ':' + index;
  const chain = key === 'structuralReview';
  const title = roleInfo[key][0] + (multiple(key) ? ' ' + (index + 1) : '');
  const caption = t ? name(t) : 'Choose a model';
  const model = button('model:' + id, mark(t) + `<span class="clip">${esc(caption)}</span>` + icon('expand'),
    'field model', `aria-label="${title} model, ${esc(caption)}" title="${esc(t ? t.provider + ' / ' + t.model : caption)}"`);
  const order = chain && t ? `<span class="position" title="${index ? 'Backup ' + index : 'Primary'}">${index + 1}</span>` : '';
  const tools = [];
  if (chain && index > 0) tools.push(compact('up:' + id, 'up', 'Move reviewer ' + (index + 1) + ' up'));
  if (chain && index < list.length - 1) tools.push(compact('down:' + id, 'down', 'Move reviewer ' + (index + 1) + ' down'));
  if (multiple(key) && list.length > 1) tools.push(compact('remove:' + id, 'close', 'Remove ' + title));
  const unknown = t && !known(t)?.levels.includes(t.level);
  return `<div class="pair ${t ? '' : 'empty'}">
    ${order}${model}${t ? effortControl(t, id, title) : ''}
    ${tools.length ? `<div class="tools">${tools.join('')}</div>` : ''}
    </div>${unknown ? '<p class="notice">Outside this list · T3 will check availability before use.</p>' : ''}`;
}

function modeControl(value) {
  const profile = machine ? `${levelName(machine.tier)} · ${machine.cpuCount} logical CPUs · ${machine.memGB} GB RAM` : '';
  const help = value === 'conservative' ? 'Run one heavy check at a time.'
    : !machine ? 'Use this computer’s capacity to set the limit.'
    : machine.heavySlots === 2 ? 'Run up to two isolated checks together when CPU and memory allow.'
    : 'This computer runs one heavy check at a time automatically.';
  return `<div class="counts" role="group" aria-label="Heavy checks">${Object.entries(modes).map(([mode, text]) =>
    button('mode:' + mode, text, '', `aria-pressed="${mode === value}"`)).join('')}</div>
    <p class="capacity" aria-live="polite">${help}</p>${profile ? `<p class="hardware">${esc(profile)}</p>` : ''}`;
}

function role(key) {
  const [title, description] = roleInfo[key];
  const value = draft[key], rec = recommended[key];
  const list = asList(value);
  const suggestion = !rec ? '' : equal(value, rec)
    ? `<span class="suggestion">${icon('sparkle')} Recommended</span>`
    : button('suggest:' + key, icon('sparkle') + 'Use recommended', 'suggestion quiet',
      `title="${esc(key === 'queueMode' ? modes[rec] : isCount(key) ? rec : asList(rec).map(label).join(', '))}"`);
  const count = `<div class="counts" role="group" aria-label="${title}">${Array.from({ length: countLimits[key] ?? 0 }, (_, i) => i + 1).map(n =>
    button('count:' + key + ':' + n, n, '', `aria-pressed="${n === value}"`)).join('')}</div>`;
  return `<div class="role" id="role-${key}">
      <div class="between"><h2>${title}</h2>${suggestion}</div>
      <p>${description}</p>
      ${invalid.includes(key) ? '<p class="notice">Your saved value is invalid. Check its replacement before saving.</p>' : ''}
      ${key === 'queueMode' ? modeControl(value) : isCount(key) ? count : list.length ? list.map((t, i) => modelRow(key, t, i, list)).join('') : modelRow(key, null, 0, [])}
      ${multiple(key) && list.length ? button('model:' + key + ':' + list.length,
        icon('plus') + (key === 'structuralReview' ? 'Add backup' : key === 'review' ? 'Add reviewer' : 'Add researcher'), 'add quiet') : ''}
    </div>`;
}

function describe(value) {
  if (!value) return '<span>Not set</span>';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return modes[value];
  return asList(value).map(t => `<span>${esc(known(t) ? label(t) : t.provider + ' / ' + label(t))}</span>`).join('');
}

function summary() {
  return steps.slice(0, last).map(([title, symbol, roles], index) => `<div class="summary-group">
    <div class="between"><h2>${icon(symbol)}${title}</h2>${button('edit:' + index, icon('edit') + 'Edit', 'quiet', `aria-label="Edit ${title}"`)}</div>
    ${roles.map(key => `<div class="summary-row">
      <div>${roleInfo[key][0]}${changed(key) ? '<span class="delta">' + (values[key] || invalid.includes(key) ? 'Changed' : 'New') + '</span>' : ''}</div>
      <div class="summary-value">
        ${changed(key) && values[key] ? `<del>${describe(values[key])}</del>` : ''}
        ${describe(draft[key])}
        ${!isLimit(key) && asList(draft[key]).some(t => !known(t)?.levels.includes(t.level))
          ? '<small class="notice">Check availability in T3 before use</small>' : ''}
        ${changed(key) && values[key] ? button('restore:' + key, 'Restore saved', 'restore quiet', `aria-label="Restore saved ${roleInfo[key][0]}"`) : ''}
      </div></div>`).join('')}</div>`).join('');
}

function render(animate = false) {
  const [title, , roles] = steps[step], count = changes().length;
  const review = step === last;
  $('nav').innerHTML = steps.map(([text, symbol, group], i) =>
    button('step:' + i, icon(symbol) + text + (i === last && count ? `<span class="badge">${count}</span>`
      : group.some(changed) ? '<b class="dot" aria-label="Edited"></b>' : ''), 'nav', i === step ? 'aria-current="step"' : '')
  ).join('');
  $('jump').innerHTML = `<span class="clip">${title}</span>` + icon('expand');
  $('jump').setAttribute('aria-label', 'Jump to step, ' + title);
  $('preset').innerHTML = icon('sparkle') + '<span>Use recommended<small>Preview Rafpot’s picks</small></span>' + icon('next');
  $('preset').disabled = !Object.keys(recommended).length;
  $('progress').innerHTML = `Step ${step + 1} of ${steps.length}<div class="segments">${steps.map((_, i) => `<i class="${i <= step ? 'on' : ''} ${i === step && animate ? 'current' : ''}"></i>`).join('')}</div>`;
  $('content').classList.toggle('long', roles.some(multiple) || roles.includes('queueMode'));
  const missing = keys.filter(key => !draft[key]);
  const sub = review ? (count ? `${count} ${count === 1 ? 'change' : 'changes'} to your preferences. Check your choices before saving.` : 'Your choices match your saved preferences.')
    : roles.every(isLimit) ? 'Choose how much work can run at once.'
    : 'Choose a model and reasoning level for each role.';
  const undo = backup ? `<div class="undo between">Recommended choices applied.${button('undo', 'Undo')}</div>` : '';
  $('content').innerHTML = `<h1 id="title" tabindex="-1">${title}</h1><p class="intro">${sub}</p>
    ${!live && !roles.every(isLimit) ? '<p class="notice">Offline suggestions · T3 will check availability before use.</p>' : ''}
    ${review ? undo + (missing.length ? `<p class="notice">Choose a model for ${missing.map(k => roleInfo[k][0]).join(', ')}.</p>` : '') + summary() : roles.map(role).join('')}`;
  const previous = step && !returning ? button('back', icon('back') + 'Back', 'quiet') : '';
  const status = review || previous ? '' : '<span class="status">' + icon('lock') + 'Saved locally after review</span>';
  const action = review ? (count ? 'Save preferences' : 'Done') : returning || step + 1 === last ? 'Review changes' : 'Next';
  $('actions').innerHTML = `${previous}${status}<div class="fill"></div>
    ${button('next', action + icon(review ? 'check' : 'next'), 'primary',
      review && missing.length ? 'disabled' : 'title="⌘ / Ctrl + Enter"')}`;
  if (animate) {
    $('scroll').scrollTop = 0;
    $('title').focus({ preventScroll: true });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      $('content').animate([{ opacity: .5, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }],
        { duration: 210, easing: 'cubic-bezier(.2,.7,.3,1)' });
    }
  }
}

function go(index, fromSummary = false) {
  returning = fromSummary;
  step = index;
  warning('');
  render(true);
}

function focusControl(action) {
  const control = $('shell').querySelector(`[data-action="${action}"]`);
  (control || $('title')).focus({ preventScroll: true });
  control?.scrollIntoView({ block: 'nearest' });
}

function put(key, value, focus) {
  draft[key] = value;
  backup = null;
  warning('');
  render();
  focusControl(focus);
}

function selectTarget(key, index, t, focus) {
  if (!multiple(key)) return put(key, t, focus);
  const list = asList(draft[key]);
  if (list.some((old, i) => i !== index && sameTarget(old, t))) {
    warning('That model and level are already in this list.');
    render();
    return focusControl(focus);
  }
  list[index] = t;
  put(key, list, focus);
}

let editing;
function showOptions() {
  const { key, current } = editing;
  const query = $('search').value.trim().toLowerCase();
  const suggested = options[key] || [];
  const rows = models.map((m, i) => {
    const rank = suggested.findIndex(t => sameModel(t, m));
    const checked = current && sameModel(m, current);
    return { m, i, rank: rank === -1 ? (checked ? suggested.length : Infinity) : rank, checked };
  }).filter(({ m }) => [m.label, m.model, m.provider, providerName(m.provider)].some(s => s.toLowerCase().includes(query)))
    .sort((a, b) => a.rank - b.rank);
  $('results').innerHTML = rows.map(({ m, i, rank, checked }) =>
    `<button class="choice" data-model="${i}" aria-pressed="${!!checked}">
      ${mark(m)}<span class="clip">${esc(m.label)}<small>${esc(providerName(m.provider))}</small></span>
      ${suggested[rank] ? `<small class="recommended" title="Suggested reasoning">${icon('sparkle')}${esc(levelName(suggested[rank].level))}</small>` : ''}
      ${checked ? icon('check') : ''}</button>`).join('') || '<p class="no-match">No match. You can enter a custom model below.</p>';
  $('results').scrollTop = 0;
}

function customMode(on) {
  $('manual').hidden = !on;
  $('library').hidden = on;
  $('picker-title').textContent = on ? 'Custom model' : 'Choose a model';
  $('problem').textContent = '';
  if (on) $('manual').elements.provider.focus();
  else {
    showOptions();
    $('search').focus();
  }
}

function openPicker(key, index, custom) {
  const current = asList(draft[key])[index];
  editing = { key, index, current };
  $('search').value = '';
  $('picker').showModal();
  const fields = $('manual').elements;
  for (const f of ['provider', 'model', 'level']) fields[f].value = current?.[f] || '';
  customMode(custom);
}

function choose(t) {
  const { key, index } = editing;
  const problem = targetProblem(t, models);
  if (problem) return $('problem').textContent = problem;
  $('picker').close();
  selectTarget(key, index, t, `model:${key}:${index}`);
}

$('results').onclick = event => {
  const row = event.target.closest('[data-model]');
  if (!row) return;
  const { key, current } = editing;
  const m = models[Number(row.dataset.model)];
  const recommendedLevel = options[key]?.find(t => sameModel(m, t))?.level;
  const level = current && sameModel(current, m) && m.levels.includes(current.level) ? current.level : recommendedLevel || m.preferred;
  choose({ provider: m.provider, model: m.model, level });
};
$('search').oninput = showOptions;
$('library').onkeydown = event => {
  const rows = [...$('results').querySelectorAll('button')];
  if (event.key === 'Enter' && event.target === $('search')) {
    event.preventDefault();
    if (rows.length) rows[0].click();
    else customMode(true);
  }
  if (['ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault();
    const i = rows.indexOf(event.target);
    (rows[i + (event.key === 'ArrowUp' ? -1 : 1)] || $('search')).focus();
  }
};
$('manual').onsubmit = event => {
  event.preventDefault();
  const entries = [...new FormData(event.target)].map(([k, v]) => [k, v.trim()]);
  choose(Object.fromEntries(entries));
};
$('dismiss').onclick = () => $('picker').close();
$('browse').onclick = () => customMode(false);
$('custom').onclick = () => customMode(true);
$('picker').addEventListener('click', event => {
  if (event.target !== $('picker')) return;
  const box = $('picker').getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) $('picker').close();
});

$('jump').onclick = () => {
  const rows = steps.map(([text, symbol], value) => ({ value, text, html: icon(symbol) + text }));
  openChoices($('jump'), 'Setup steps', rows, step, go);
};

const fields = $('manual').elements;
fields.provider.onclick = () => {
  const rows = [...new Set(models.map(m => m.provider))].map(value => ({ value, text: value, html: esc(value) }));
  openChoices(fields.provider, 'Provider', rows, fields.provider.value, value => { fields.provider.value = value; });
};
fields.level.onclick = () => {
  const model = known({ provider: fields.provider.value, model: fields.model.value });
  const levels = model?.levels || [...new Set(models.flatMap(m => m.levels))];
  const rows = levels.map(value => ({ value, text: value, html: effortLabel(value, model?.levels) }));
  openChoices(fields.level, 'Reasoning level', rows, fields.level.value, value => { fields.level.value = value; });
};

$('shell').onclick = event => {
  const target = event.target.closest('[data-action]');
  if (!target || busy) return;
  const [action, key, number] = target.dataset.action.split(':');
  const i = Number(number);
  if (action === 'step' || action === 'edit') go(Number(key), action === 'edit');
  if (action === 'next') {
    if (step === last) return finish(false);
    go(returning ? last : step + 1);
  }
  if (action === 'back') go(returning ? last : step - 1);
  if (action === 'cancel') return finish(true);
  if (action === 'preset') {
    backup ??= draft;
    draft = { ...draft, ...recommended };
    go(last);
  }
  if (action === 'undo') {
    draft = backup;
    backup = null;
    go(last);
  }
  if (action === 'model' || action === 'custom') openPicker(key, i, action === 'custom');
  if (action === 'effort') {
    const current = asList(draft[key])[i];
    const suggested = options[key]?.find(t => sameModel(t, current))?.level;
    const levels = known(current).levels;
    const rows = levels.map(value => ({
      value, text: levelName(value), html: effortLabel(value, levels) + (value === suggested
        ? '<small class="hint">' + icon('sparkle') + 'Suggested</small>' : ''),
    }));
    openChoices(target, roleInfo[key][0] + ' reasoning', rows, current.level, level => {
      if (level !== current.level) selectTarget(key, i, { ...current, level }, target.dataset.action);
    });
  }
  if (action === 'mode') put('queueMode', key, target.dataset.action);
  if (action === 'count') put(key, i, target.dataset.action);
  if (action === 'suggest') put(key, recommended[key], key === 'queueMode' ? 'mode:auto' : isCount(key) ? `count:${key}:${recommended[key]}` : `model:${key}:0`);
  if (action === 'restore') put(key, values[key], 'edit:' + steps.findIndex(([, , group]) => group.includes(key)));
  if (['remove', 'up', 'down'].includes(action)) {
    const list = [...draft[key]];
    const [item] = list.splice(i, 1);
    const to = action === 'remove' ? Math.min(i, list.length - 1) : i + (action === 'up' ? -1 : 1);
    if (action !== 'remove') list.splice(to, 0, item);
    put(key, list, `model:${key}:${to}`);
  }
};

document.addEventListener('keydown', event => {
  if (busy || $('picker').open || $('shell').hidden || event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
  event.preventDefault();
  if (!event.repeat) $('actions').querySelector('.primary').click();
});

async function start() {
  ({ keys, values, invalid, machine, models, live, revision } = await request('settings'));
  options = suggestions(keys, models);
  recommended = recommendations(options);
  steps = sections.map(([name, glyph, group]) => [name, glyph, group.filter(k => keys.includes(k))])
    .filter(([, glyph, group]) => group.length || glyph === 'summary');
  last = steps.length - 1;
  draft = { ...recommended, ...values };
  $('dismiss').innerHTML = icon('close');
  $('search-icon').innerHTML = icon('search');
  $('custom').innerHTML = icon('plus') + 'Custom model';
  $('shell').hidden = false;
  $('result').hidden = true;
  watch();
  render();
}
start().catch(err => {
  $('shell').hidden = true;
  $('result').hidden = false;
  $('result').textContent = err.message + ' Open /rafpot-preferences again to reconnect.';
});
