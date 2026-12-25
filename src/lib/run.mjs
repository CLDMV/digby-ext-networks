/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/run.mjs
 *	@Date: 2026-12-25T13:55:07-08:00 (1798235707)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T13:55:07-08:00 (1798235707)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/*
 * ONE ROUND FOR ONE DRIVER (CLDMV/digby#19): ask, settle, store, announce. It holds in memory what a restart may forget:
 * whether somebody wants the driver read now, when to look again, and which round is the one being waited for.
 *
 * Both calls to the driver are made outside the job's action, so they don't count against its deadline, and everything
 * is stored in one action of its own.
 */

import { self } from "@cldmv/rummage/runtime";
import { settings } from "../../sql/settings.mjs";
import { capabilities, readable } from "./contract.mjs";
import { ask, get, list, watch } from "./drivers.mjs";
import { writeNetworks } from "./records.mjs";
import { readReport } from "./report.mjs";
import { settle, trusted, whose } from "./settle.mjs";
import { clearWaits, readRuns, readSightings, readSource, writeRun, writeSightings, writeSource } from "./store.mjs";
import { after, blocked, due, soonest } from "./wait.mjs";

/** How often a driver's job looks whether something is due, in milliseconds. */
const LOOK = 5_000;
/** Of two notes, the one that ends more waits stays. */
const NOTES = Object.freeze({ registered: 1, now: 2, changed: 3 });

const _memo = new Map(); // driver id → { marker, note, next, capabilities }
const _jobs = new Map(); // driver id → the job's handle
let _host = null; // what `begin` captured

function memo(id) {
	if (!_memo.has(id)) _memo.set(id, { marker: null, note: null, next: 0, capabilities: null });
	return _memo.get(id);
}

/** Read this driver at its job's next look. Taken away when a round starts, so a running round can't cancel it. */
export function wish(id, note) {
	const m = memo(id);
	if (!m.note || NOTES[note] > NOTES[m.note]) m.note = note;
}

/**
 * "Read now": end the waits and read at the job's next look. A changed certificate isn't something reading again ends.
 * @returns {Promise<string|null>} why it won't be read, or null when it will
 */
export async function readNow(id) {
	const reason = blocked(await readRuns({ driver: id }));
	if (reason) return reason;
	await clearWaits(id);
	wish(id, "now");
	return null;
}

/** The round that is running for this driver no longer counts: its answer is out of date. */
export function forget(id) {
	memo(id).marker = null;
}

/** What the driver said it can read at its last round, or null. */
export function lastCapabilities(id) {
	return _memo.get(id)?.capabilities ?? null;
}

/** A registration or removal of a driver: one job for each that is there, whatever came before. */
function follow(id, there) {
	forget(id);
	_jobs.get(id)?.cancel();
	_jobs.delete(id);
	if (!there) return;
	wish(id, "registered");
	const { every, round: tick } = _host;
	_jobs.set(
		id,
		every(LOOK, () => tick({ driver: id }), { name: `networks.read.${id}` })
	);
}

/**
 * Called once at activate, with what a call later than this one can't reach by itself.
 * @param {{ every: Function, round: Function, setting: (key: string) => Promise<number> }} host — the scheduler's
 *   `every`, this extension's `source.round` leaf, and its own settings
 */
export function begin(host) {
	_host = host;
	watch(follow);
	for (const { id } of list()) follow(id, true);
}

export function end() {
	for (const job of _jobs.values()) job.cancel();
	_jobs.clear();
	_memo.clear();
	_host = null;
}

async function pauses() {
	// A setting nobody has changed reads as null, not as its default.
	const read = async (kind, what) => (await _host.setting(`pause.${kind}.${what}`)) ?? settings[`pause.${kind}.${what}`].default;
	return {
		lan: { devices: await read("lan", "devices"), other: await read("lan", "other") },
		overlay: { devices: await read("overlay", "devices"), other: await read("overlay", "other") }
	};
}

/** Both calls to the driver. A `{ reason }` from either counts for the whole driver. */
async function listen(entry, parts) {
	const told = await ask(entry.id, "capabilities");
	if (told.reason) return { failed: told.reason };
	const can = capabilities(told.answer, { writes: entry.writes });
	const asked = parts.filter((part) => readable(can.reads[part]));
	if (!asked.length) return { capabilities: can };
	const answered = await ask(entry.id, "report", { parts: asked });
	if (answered.reason) return { capabilities: can, failed: answered.reason };
	return { capabilities: can, report: readReport(answered.answer, asked, self.wire.address) };
}

/** What each due part got: its part of the report, the driver's reason, or why it wasn't asked for. */
function outcomesOf(parts, heard) {
	const failed = (reason) => ({ state: "failed", reason, retry: null, rows: [], dropped: 0, unsure: [] });
	return Object.fromEntries(
		parts.map((part) => {
			if (heard.failed) return [part, failed(heard.failed)];
			return [part, heard.report?.parts[part] ?? { ...failed(heard.capabilities.reads[part].reason), unasked: true }];
		})
	);
}

/** Store one round's answer. Runs inside one action, and reads what it compares with inside it. */
async function keep(entry, parts, heard) {
	const driver = entry.id;
	const now = Date.now();
	const at = new Date(now).toISOString();
	const rows = await readRuns({ driver });
	const stored = (await readSource(driver)) ?? { driver, kind: entry.kind, source: null, other: null, since: null };
	const reported = heard.report?.source.id ?? null;
	const who = whose({ stored, id: reported });
	const source = { ...stored, kind: entry.kind };
	if (who === "first") source.source = reported;
	if (who === "first" || who === "same") source.other = null;
	if (who === "other") source.other = reported;
	const written = await writeSource(source);

	const outcomes = outcomesOf(parts, heard);
	const rowFor = (part) => rows.find((row) => row.part === part) ?? { driver, part, tried: null, complete: null, state: null, reason: null, tries: 0, wait: null, shrunk: null };
	const next = {};
	const changed = [];
	let networks = null;
	for (const part of parts) {
		const run = rowFor(part);
		const outcome = outcomes[part];
		// Somebody else answered: nothing of it is stored and nothing goes.
		if (who === "other") {
			next[part] = outcome.state === "failed" ? { ...run, tried: at, state: "failed", reason: outcome.reason } : { ...run, tried: at };
			continue;
		}
		const have = await readSightings({ driver, part });
		const result = settle({ name: part, part: outcome, have, run, now, trust: trusted(stored, run) });
		await writeSightings(driver, part, result);
		if (part === "networks") networks = { rows: outcome.rows, renamed: result.renamed };
		next[part] = result.run;
		changed.push(...result.ids);
	}
	if (networks) await writeNetworks(driver, networks.rows, networks.renamed);
	const waits = after({ rows, outcomes, kind: entry.kind, pauses: await pauses(), now });
	for (const [part, wait] of Object.entries(waits)) next[part] = { ...(next[part] ?? rowFor(part)), ...wait };
	for (const row of Object.values(next)) await writeRun(row);

	// Announced once this action has committed, and not at all when it rolls back.
	if (changed.length) await self.host.state.changed("network-sighting", { ids: changed });
	await self.host.state.changed("network-source", { ids: [written.id] });
	return Object.values({ ...Object.fromEntries(rows.map((row) => [row.part, row])), ...next });
}

/**
 * The job's look at one driver: done at once when nothing is due.
 * @param {string} id
 */
export async function round(id) {
	const entry = get(id);
	const m = memo(id);
	if (!entry || (!m.note && Date.now() < m.next)) return;
	const note = m.note;
	m.note = null;
	// Until this round has stored, the next look reads the store again.
	m.next = 0;
	const rows = await readRuns({ driver: id });
	const parts = due({ rows, note, now: Date.now() });
	if (!parts.length) {
		m.next = soonest(rows);
		return;
	}
	const marker = Symbol(id);
	m.marker = marker;
	const heard = await self.host.actions.outside(() => listen(entry, parts));
	// Nothing outside the action changes before it has committed: a conflict runs it again from the start.
	const stored = await self.host.actions
		.run("networks.settle", () => (m.marker === marker ? keep(entry, parts, heard) : null))
		.catch((err) => {
			// Nothing was stored, so what was wanted of this round is wanted still.
			if (note) wish(id, note);
			throw err;
		});
	if (!stored) return;
	m.capabilities = heard.capabilities ?? m.capabilities;
	m.next = soonest(stored);
}
