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
  const maxLoad = Number((Math.max(2, cpuCount * 0.85)).toFixed(2));
  return {
    tier,
    cpuCount,
    memGB: Number(memGB.toFixed(1)),
    heavySlots: tier === 'strong' ? 2 : 1,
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

// Called with the queue lock held. Return the job to admit and, if an integration
// check jumps the line, the builder owed the next turn. The reservation lives on
// the waiting job, so normal cancellation and PID reaping remove it too.
export function nextHeavy(waiting, running) {
  const line = waiting.filter(job => job.lane === 'heavy');
  const first = line[0];
  if (!first) return {};
  const owed = line.find(job => job.nextTurn);
  if (owed) return { job: owed };

  // Drain for the oldest incompatible job. Do not keep feeding the spare slot
  // from behind it while it waits for the running check to finish.
  const barrier = running ? line.findIndex(job => !canPair(running, job)) : -1;
  if (barrier === 0) return { job: first };
  const ready = barrier < 0 ? line : line.slice(0, barrier);
  const priority = ready.some(job => job.priority);
  const peers = ready.filter(job => !!job.priority === priority);
  const other = running && peers.find(job => job.project !== running.project);
  const job = other || peers[0];
  const skipped = priority && ready.slice(0, ready.indexOf(job)).find(entry => !entry.priority);
  return { job, skipped };
}
