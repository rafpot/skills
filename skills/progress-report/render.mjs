#!/usr/bin/env node
// Fills template.html with a count of tickets and writes the page to the temp folder.
//
//   node render.mjs --counts done=37,building=2,waiting=16,not-started=1
//   node render.mjs tickets.json [--kinds]          tickets.json: [{ "name", "kind", "state" }, …]
//   node render.mjs --wayfinder <map.md> [--kinds]  reads the map's issues/ folder itself
//
// Options: --kinds  add the split by kind (needs tickets, not bare counts)
//          --unit question   the word for one item (default: ticket)
//          --rename Prototype=Design,Task=Tests   show a kind under another name
//          --text   print the text bar instead of writing a page
//
// Prints one line of JSON: { "path", "height", "counts", "total" }, or the text bar with --text.

import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const STATES = ['done', 'verifying', 'building', 'waiting', 'not-started'];
const MAX_KINDS = 6; // the theme has six chart colours; further kinds fold into "Other"

const fail = (message) => { console.error('progress-report: ' + message); process.exit(1); };

// ---- arguments
const args = process.argv.slice(2);
const flags = { kinds: false, text: false, unit: 'ticket' };
let file = null;
for (let i = 0; i < args.length; i++) {
	const a = args[i];
	if (a === '--kinds') flags.kinds = true;
	else if (a === '--text') flags.text = true;
	else if (['--counts', '--wayfinder', '--unit', '--rename'].includes(a)) {
		if (args[i + 1] == null) fail(a + ' needs a value.');
		flags[a.slice(2)] = args[++i];
	} else if (a.startsWith('--')) fail('unknown option ' + a);
	else file = a;
}
const unit = flags.unit.toLowerCase();
const units = unit.endsWith('s') ? unit : unit + 's';

// ---- where the tickets come from
const normalState = (s) => {
	const v = String(s).trim().toLowerCase().replace(/[_ ·]+/g, '-');
	if (v === 'merged-awaiting-verification' || v === 'awaiting-verification') return 'verifying';
	const alias = { 'in-progress': 'building', 'waiting-for-you': 'waiting', blocked: 'not-started', todo: 'not-started', open: 'not-started', resolved: 'done', closed: 'done' };
	const state = alias[v] ?? v;
	if (!STATES.includes(state)) fail(`unknown state "${s}". Use one of: ${STATES.join(', ')}.`);
	return state;
};

function fromWayfinder(mapPath) {
	const dir = join(dirname(mapPath), 'issues');
	let names;
	try { names = readdirSync(dir).filter((n) => n.endsWith('.md')).sort(); } catch { fail('no issues/ folder beside ' + mapPath); }
	const field = (text, key) => (text.match(new RegExp('^' + key + ':\\s*(.*)$', 'mi')) || [, ''])[1].trim();
	const read = names.map((n) => {
		const text = readFileSync(join(dir, n), 'utf8');
		return {
			id: (n.match(/^(\d+)/) || [, n])[1],
			name: (text.match(/^#\s+(.+)$/m) || [, n])[1].trim(),
			type: field(text, 'Type'),
			status: field(text, 'Status').toLowerCase(),
			blockedBy: field(text, 'Blocked by').match(/\d+/g) || [],
		};
	});
	const resolved = new Set(read.filter((t) => t.status.startsWith('resolved')).map((t) => t.id));
	return read.map((t) => {
		const kind = (t.type.match(/^[A-Za-z]+/) || ['Ticket'])[0];
		const needsUser = /HITL/i.test(t.type);
		const free = t.blockedBy.every((b) => resolved.has(b));
		const state = t.status.startsWith('resolved') ? 'done'
			: /^(verifying|merged[ ·-]+awaiting[ -]verification)/.test(t.status) ? 'verifying'
			: t.status.startsWith('claimed') ? 'building' : free && needsUser ? 'waiting' : 'not-started';
		return { name: t.name, kind: kind.charAt(0).toUpperCase() + kind.slice(1).toLowerCase(), state };
	});
}

let tickets = null;
let counts = Object.fromEntries(STATES.map((s) => [s, 0]));

if (flags.counts) {
	for (const part of flags.counts.split(',')) {
		const [key, value] = part.split('=');
		const n = Number(value);
		if (!Number.isInteger(n) || n < 0) fail(`"${part}" is not state=number.`);
		counts[normalState(key)] += n;
	}
} else {
	if (flags.wayfinder) tickets = fromWayfinder(flags.wayfinder);
	else if (file) {
		let parsed;
		try { parsed = JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8')); } catch (e) { fail('cannot read ' + file + ': ' + e.message); }
		const list = Array.isArray(parsed) ? parsed : parsed.tickets;
		if (!Array.isArray(list)) fail('the file must hold a list of tickets, or { "tickets": [...] }.');
		tickets = list.map((t, i) => ({ name: String(t.name ?? `${unit} ${i + 1}`), kind: String(t.kind ?? cap(unit)), state: normalState(t.state) }));
	} else fail('give --counts, a tickets file, or --wayfinder <map.md>.');
	for (const t of tickets) counts[t.state] += 1;
}
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

// ---- kinds: rename, then keep the six largest
if (tickets && flags.rename) {
	const map = Object.fromEntries(flags.rename.split(',').map((p) => p.split('=').map((s) => s.trim())));
	for (const t of tickets) if (map[t.kind]) t.kind = map[t.kind];
}
if (tickets) {
	const size = {};
	for (const t of tickets) size[t.kind] = (size[t.kind] || 0) + 1;
	const ranked = Object.keys(size).sort((a, b) => size[b] - size[a]);
	if (ranked.length > MAX_KINDS) {
		const keep = new Set(ranked.slice(0, MAX_KINDS - 1));
		for (const t of tickets) if (!keep.has(t.kind)) t.kind = 'Other';
	}
	// Rows keep the order kinds first appear in, "Other" last, so a kind keeps its colour from one report to the next.
	const order = [...new Set(tickets.map((t) => t.kind))].sort((a, b) => (a === 'Other') - (b === 'Other'));
	tickets = tickets.map((t, i) => [t, i]).sort((a, b) => order.indexOf(a[0].kind) - order.indexOf(b[0].kind) || a[1] - b[1]).map(([t]) => t);
}
if (flags.kinds && !tickets) fail('--kinds needs tickets with a kind each, not bare counts.');

const total = STATES.reduce((n, s) => n + counts[s], 0);

// ---- the text bar, for a terminal with no page to show
if (flags.text) {
	const cell = { done: '█', verifying: '▤', building: '▒', waiting: '▓', 'not-started': '░' };
	console.log(STATES.map((s) => cell[s].repeat(counts[s])).join('') + `   ${counts.done}/${total} done`);
	console.log('');
	console.log('█ done · ' + (counts.verifying ? '▤ Merged · awaiting verification · ' : '') + '▒ in progress · ▓ waiting for you · ░ not started');
	if (flags.kinds) {
		console.log('');
		const kinds = [...new Set(tickets.map((t) => t.kind))];
		const width = Math.max(...kinds.map((k) => k.length));
		for (const k of kinds) {
			const list = tickets.filter((t) => t.kind === k);
			const row = STATES.map((s) => cell[s].repeat(list.filter((t) => t.state === s).length)).join('');
			console.log(`${k.padEnd(width)}  ${row}   ${list.filter((t) => t.state === 'done').length}/${list.length}`);
		}
	}
	process.exit(0);
}

// ---- the page
const here = dirname(fileURLToPath(import.meta.url));
const template = readFileSync(join(here, 'template.html'), 'utf8');
const slot = '/*__DATA__*/null';
if (!template.includes(slot)) fail('template.html has no DATA slot.');
const data = { counts, unit, units, kinds: flags.kinds, tickets: flags.kinds ? tickets : null };
// "<" is escaped so a ticket's name can never close the script tag.
const page = template.replace(slot, () => JSON.stringify(data).replace(/</g, '\\u003c'));

const outDir = join(tmpdir(), 'progress-report');
mkdirSync(outDir, { recursive: true });
const path = join(outDir, `progress-${Date.now()}.html`);
writeFileSync(path, page);

// A height at the 728px reply width. Allow for the longer verification legend. Each kind adds a row,
// and a row past 27 squares wraps onto further lines.
let height = 108 + (counts.verifying && STATES.filter(s => counts[s]).length >= 4 ? 24 : 0);
if (flags.kinds) {
	const kinds = [...new Set(tickets.map((t) => t.kind))];
	const wrapped = kinds.reduce((n, k) => n + Math.max(0, Math.ceil(tickets.filter((t) => t.kind === k).length / 27) - 1), 0);
	height += 227 + 55 * kinds.length + 21 * wrapped + (kinds.length > 4 ? 24 : 0);
}
console.log(JSON.stringify({ path, height, counts, total }));
