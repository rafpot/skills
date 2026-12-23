// Shared by queue admission and the read-only profile in Workload limits.
import { cpus, totalmem } from 'node:os';

export function machineProfile() {
  const cpuCount = Number(process.env.RAFPOT_QUEUE_CPUS || cpus().length) || 1;
  const memGB = Number(process.env.RAFPOT_QUEUE_MEM_GB || (totalmem() / 1024 ** 3)) || 0;
  let tier = 'strong';
  let lightSlots = 3;
  let lightDuringHeavy = 1;
  if (cpuCount <= 8 || memGB <= 16) {
    tier = 'weak';
    lightSlots = 1;
    lightDuringHeavy = 0;
  } else if (cpuCount <= 14 || memGB <= 32) {
    tier = 'mid';
    lightSlots = 2;
    lightDuringHeavy = 1;
  }
  // The third slot is restricted to disposable performance trials.
  const trial = process.env.RAFPOT_QUEUE_DIR && process.env.RAFPOT_QUEUE_DIR === process.env.RAFPOT_PREFS_DIR;
  const slots = trial && ['1', '3'].includes(process.env.RAFPOT_QUEUE_TRIAL_SLOTS)
    ? Number(process.env.RAFPOT_QUEUE_TRIAL_SLOTS) : 2;
  const maxLoad = Number((Math.max(2, cpuCount * 0.85)).toFixed(2));
  return {
    tier,
    cpuCount,
    memGB: Number(memGB.toFixed(1)),
    heavySlots: tier === 'strong' ? slots : 1,
    lightSlots,
    lightDuringHeavy,
    maxLoad,
  };
}

// A workspace is the Git worktree root, even if the command starts in a subfolder.
// Missing identity or isolation evidence (including old queue entries) means exclusive.
export function canPair(first, second) {
  return first.isolated === true && second.isolated === true &&
    !!first.workspace && !!second.workspace && first.workspace !== second.workspace;
}

// Fair even when there is only one slot. A short list of recently served
// projects rotates newcomers into the same priority class in arrival order.
export function rotate(peers, recent = []) {
  return peers.reduce((first, job) =>
    recent.indexOf(job.project) < recent.indexOf(first.project) ? job : first);
}

export function served(state, lane, project) {
  if (!project) return;
  state.turns ??= {};
  const previous = state.turns[lane] ?? [];
  state.turns[lane] = [...previous.filter(p => p !== project).slice(-31), project];
}

// A skipped job owns the next turn, even if that requires draining the machine.
// Keep this reservation on the waiter so cancellation releases it automatically.
export function nextHeavy(waiting, running, recent) {
  const active = [].concat(running || []);
  const line = waiting.filter(job => job.lane === 'heavy');
  const first = line[0];
  if (!first) return {};
  const owed = line.find(job => job.nextTurn);
  if (owed) return { job: owed };
  // Older waiters choose by the active project alone. Agree on the turn
  // during live upgrades so two versions never wait on one another.
  const mixed = line.some(job => job.policy !== 2);
  const compatible = job => active.every(other => canPair(other, job));
  const barrier = line.findIndex(job => !compatible(job));
  const ready = barrier > 0 ? line.slice(0, barrier) : line.filter(compatible);
  if (!ready.length) return { job: first };
  if (!compatible(first)) {
    // Mixed versions cannot safely honour new bypass rules.
    if (!first.project || mixed) return { job: first };
    return { job: ready[0], skipped: first };
  }
  const priority = ready.some(job => job.priority);
  const peers = ready.filter(job => !!job.priority === priority);
  const job = rotate(peers, mixed || !recent ? active.map(j => j.project) : recent);
  const skipped = priority && line.slice(0, line.indexOf(job)).find(entry => !entry.priority);
  return { job, skipped };
}

// Reserve a place for short, cheap work. When competing for the last slot,
// let at most three short jobs pass an ordinary check.
export function nextLight(waiting, lights, recent, reserve) {
  const line = waiting.filter(job => job.lane === 'light');
  if (!line.length) return {};
  if (line.some(j => j.policy !== 2) && line.some(j => j.policy === 2)) return { job: line[0] };
  const quick = line.filter(j => j.quick);
  const regular = line.filter(j => !j.quick);
  const due = regular.find(j => j.passes >= 3);
  if (reserve && quick.length && !lights.some(j => j.quick) && (!due || lights.length)) {
    return { job: rotate(quick, recent), skipped: lights.length ? undefined : regular[0] };
  }
  return { job: due || rotate(line, recent) };
}

// Only downgrade work. History never grants isolation or fast status to
// arbitrary commands. Three consecutive quick successes restore eligibility.
export function classify(lane, quick, samples) {
  if (lane !== 'light') return { lane, quick: false };
  let short = 0, slow = 0, eligible = true;
  for (const ms of samples.slice(-10)) {
    if (ms >= 30_000) {
      eligible = false;
      short = 0;
      if (ms > 90_000) slow++;
    } else if (++short === 3) {
      slow = 0;
      eligible = true;
    }
  }
  return slow >= 2 ? { lane: 'heavy', quick: false } : { lane, quick: quick && eligible };
}
