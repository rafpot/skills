// A preset is always a provider/model/effort combination. Never invent a level for a preset.
const presets = {
  fable: ['claudeAgent', 'claude-fable-5-2', 'Claude Fable 5.2'],
  opus: ['claudeAgent', 'claude-opus-5-5', 'Claude Opus 5.5'],
  opus56: ['claudeAgent', 'claude-opus-5-6', 'Claude Opus 5.6'],
  neon: ['antigravity', 'gemini-4-neon', 'Gemini 4 Neon'],
  astra: ['codex', 'gpt-6.2-astra', 'GPT-6.2 Astra'],
  astra63: ['codex', 'gpt-6.3-astra', 'GPT-6.3 Astra'],
  sol: ['codex', 'gpt-6.2-sol', 'GPT-6.2 Sol'],
  terra: ['codex', 'gpt-6.1-terra', 'GPT-6.1 Terra'],
};

const choices = {
  buildTicketsOrchestrate: 'fable neon astra',
  buildTicketsAdvisor: 'fable:medium neon:medium astra:medium opus:medium',
  build: 'opus neon',
  review: 'sol:xhigh opus neon',
  reviewCodebaseLead: 'astra63:xhigh',
  reviewCodebaseReviewers: 'opus56 neon',
  navigatorOrchestrate: 'fable neon astra',
  navigatorSession: 'neon fable sol:xhigh opus',
  design: 'opus fable neon',
  research: 'opus sol terra:xhigh neon',
  researchOrchestrate: 'fable opus astra neon',
  researchOrchestrateAuto: 'opus fable astra neon',
  queueMode: 'auto',
  maxBuilders: 5,
  maxSessions: 3,
};

// The highest value each count accepts. The editor's buttons and prefs.mjs's validation both read this.
export const countLimits = { maxBuilders: 10, maxSessions: 5 };
export const listKeys = ['review', 'research', 'reviewCodebaseReviewers'];

export const sameModel = (a, b) => a.provider === b.provider && a.model === b.model;
export const sameTarget = (a, b) => sameModel(a, b) && a.level === b.level;
const field = s => typeof s === 'string' && s.length > 0 && s.length <= 256 && s === s.trim() && !/[\x00-\x1f\x7f]/.test(s);

function friendly(id) {
  return Object.values(presets).find(p => p[1] === id)?.[2] ||
    id.replace(/^gpt-([.\d]+)-(.)(.*)$/, (_, version, first, rest) => 'GPT-' + version + ' ' + first.toUpperCase() + rest);
}

// Accept T3's providers or compact rows, keeping only portable fields. The browser never needs instance IDs.
export function catalog(input) {
  const result = [];
  function add(provider, model, levels, preferred, label) {
    if (typeof levels === 'string') levels = levels.split(/\s+/);
    if (![provider, model].every(field) || !Array.isArray(levels) || !levels.length || !levels.every(field)) {
      throw new Error('Expected a driver, a model ID and a list of reasoning levels.');
    }
    const previous = result.find(m => sameModel(m, { provider, model }));
    if (previous) {
      previous.levels = [...new Set([...previous.levels, ...levels])];
    } else {
      result.push({ provider, model, levels, preferred: levels.includes(preferred) ? preferred : levels[0],
        label: field(label) ? label : friendly(model) });
    }
  }

  if (input === undefined) {
    // Standalone launch. A live T3 catalog always replaces these offline suggestions.
    for (const [driver, id, label] of Object.values(presets)) {
      add(driver, id, 'low medium high xhigh', 'high', label);
    }
  } else if (Array.isArray(input)) {
    for (const row of input) add(...row);
  } else if (Array.isArray(input?.providers)) {
    for (const p of input.providers.filter(p => p.canRunChildTask === true)) {
      for (const m of p.models) {
        const effort = m.options?.find(o => ['reasoningEffort', 'effort', 'thought_level'].includes(o.id));
        if (effort?.values?.length) add(p.driverKind, m.id, effort.values, effort.default, m.label);
      }
    }
  } else throw new Error('Expected T3 capabilities or an array of model rows.');
  return result;
}

export function suggestions(keys, models) {
  const result = {};
  for (const key of keys) {
    if (key === 'queueMode' || typeof choices[key] === 'number') {
      result[key] = choices[key];
      continue;
    }
    const available = choices[key].split(' ').flatMap(choice => {
      const [id, level = 'high'] = choice.split(':');
      const [provider, model] = presets[id];
      return models.some(m => sameModel(m, { provider, model }) && m.levels.includes(level))
        ? [{ provider, model, level }] : [];
    });
    if (available.length) result[key] = available;
  }
  return result;
}

export function recommendations(options) {
  return Object.fromEntries(Object.entries(options).map(([key, choices]) => {
    if (!Array.isArray(choices)) return [key, choices];
    if (listKeys.includes(key)) return [key, choices.slice(0, 2)];
    return [key, choices[0]];
  }));
}

// User-invoked codebase reviews can start on a fresh install. T3 still checks each target.
export const codebaseDefaults = recommendations(suggestions(['reviewCodebaseLead', 'reviewCodebaseReviewers'], catalog()));

export function targetProblem(t, models) {
  if (!t || ![t.provider, t.model, t.level].every(field) || Object.keys(t).length !== 3)
    return 'Enter a provider, model ID and reasoning level.';
  const known = models.find(m => sameModel(m, t));
  if (known && !known.levels.includes(t.level)) return 'Choose a supported reasoning level for ' + known.label + '.';
  return '';
}
