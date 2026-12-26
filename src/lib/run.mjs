/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/run.mjs
 *	@Date: 2026-12-25T13:55:07-08:00 (1798235707)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T14:19:56-08:00 (1798237196)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/*
 * ONE ROUND FOR ONE DRIVER (CLDMV/digby#19): ask, settle, store, announce. Waits are in the store: an event is applied to
 * them there, and each look reads them there. Only the wait after an answer that couldn't be stored is in memory
 * (`unstored`), with what a restart brings again or may forget.
 *
 * THE NUMBER: each registration, removal and `driver.changed` gives the driver a new one. A look and its round belong to
 * the number they began with, and end without asking or storing anything once it is over. The registration is applied to
 * the waits by the first look of its number, which then notes that number. (After `driver.changed` that ends nothing
 * more: it has ended every wait itself.)
 *
 * Both calls to the driver are made outside the job's action, so they don't count against its deadline, and everything
 * is stored in one action of its own.
 */

import { settings } from "../../sql/settings.mjs";
import { capabilities, readable } from "./contract.mjs";
import { ask, get, list, watch } from "./drivers.mjs";
import { writeNetworks } from "./records.mjs";
import { readReport } from "./report.mjs";
import { settle, trusted, whose } from "./settle.mjs";
import { readRuns, readSightings, readSource, writeRun, writeSightings, writeSource } from "./store.mjs";
import { after, due, ended, missed, refused } from "./wait.mjs";

/** How often a driver's job looks whether something is due, in milliseconds. */
const LOOK = 5_000;

const _memo = new Map(); // driver id → { number, applied, reads, capabilities, unstored }
const _jobs = new Map(); // driver id → the job's handle
let _host = null; // what `begin` captured

function memo(id) {
	if (!_memo.has(id)) _memo.set(id, { number: 0, applied: 0, reads: 0, capabilities: null, unstored: null });
	return _memo.get(id);
}

/** The stored source row and run rows of a driver, and the wait of an answer that couldn't be stored. */
async function waits(self, driver) {
	return { source: await readSource(self, driver), rows: await readRuns(self, { driver }), unstored: lastUnstored(driver) };
}

/** What has begun for this driver no longer counts: it belongs to a number that is over. */
function outdate(id) {
	memo(id).number++;
}

/** Store what an event ends of the driver's waits, and answer the waits as they are now. */
async function store(self, event, id) {
	const m = memo(id);
	const left = await self.host.actions.run("networks.event", async () => {
		const before = await waits(self, id);
		const now = ended(event, before);
		if (now.source?.wait !== before.source?.wait) await writeSource(self, now.source);
		for (const [i, row] of now.rows.entries()) if (row.wait !== before.rows[i].wait) await writeRun(self, row);
		return now;
	});
	m.unstored = left.unstored;
	return left;
}

/**
 * "Read now" or `driver.changed`: what it ends is stored at once. A round that has begun was asked before it: after
 * "Read now" its answer still counts, but not its waits; after `driver.changed` it is out of date.
 * @param {object} self — the caller's own `self`, as for every function here that reaches the host
 * @param {"read"|"changed"} event
 * @param {string} id — the driver
 * @returns {Promise<{ source: object|null, rows: object[] }>} the waits as they are now
 */
export function happened(self, event, id) {
	if (event === "read") memo(id).reads++;
	else outdate(id);
	return store(self, event, id);
}

/**
 * "Read now": the job's next look reads what this could end the wait of.
 * @returns {Promise<string|null>} why nothing will be read, or null when something will
 */
export async function readNow(self, id) {
	return refused({ ...(await happened(self, "read", id)), now: Date.now() });
}

/** What the driver said it can read at its last round, or null. */
export function lastCapabilities(id) {
	return _memo.get(id)?.capabilities ?? null;
}

/** The wait since this driver's last answer couldn't be stored, or null. */
export function lastUnstored(id) {
	return _memo.get(id)?.unstored ?? null;
}

/** A registration or removal of a driver: one job for each that is there, whatever came before. */
function follow(id, there) {
	outdate(id);
	_jobs.get(id)?.cancel();
	_jobs.delete(id);
	if (!there) return;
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
	for (const [id, job] of _jobs) {
		outdate(id);
		job.cancel();
	}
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
async function listen(self, entry, parts) {
	const told = await ask(self, entry.id, "capabilities");
	if (told.reason) return { failed: told.reason };
	const can = capabilities(told.answer, { writes: entry.writes });
	const asked = parts.filter((part) => readable(can.reads[part]));
	if (!asked.length) return { capabilities: can };
	const answered = await ask(self, entry.id, "report", { parts: asked });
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
async function keep(self, entry, parts, heard) {
	const driver = entry.id;
	const now = Date.now();
	const at = new Date(now).toISOString();
	const held = await waits(self, driver);
	const stored = held.source ?? { driver, kind: entry.kind, source: null, other: null, since: null, wait: null };
	const outcomes = outcomesOf(parts, heard);
	const next = after({ source: stored, rows: held.rows, outcomes, kind: entry.kind, pauses: await pauses(), now });

	const reported = heard.report?.source.id ?? null;
	const who = whose({ stored, id: reported });
	const source = { ...stored, kind: entry.kind, wait: next.driver };
	if (who === "first") source.source = reported;
	if (who === "first" || who === "same") source.other = null;
	if (who === "other") source.other = reported;
	const written = await writeSource(self, source);

	const changed = [];
	let networks = null;
	for (const part of parts) {
		const run = held.rows.find((row) => row.part === part) ?? { driver, part, tried: null, complete: null, state: null, reason: null, wait: null, shrunk: null };
		const outcome = outcomes[part];
		let row = { ...run, tried: at, state: outcome.state, reason: outcome.reason };
		// Somebody else answered: how the try went is told, but nothing of it is stored and nothing goes.
		if (who !== "other") {
			const have = await readSightings(self, { driver, part });
			const result = settle({ name: part, part: outcome, have, run, now, trust: trusted(stored, run) });
			await writeSightings(self, driver, part, result);
			if (part === "networks") networks = { rows: outcome.rows, renamed: result.renamed };
			row = result.run;
			changed.push(...result.ids);
		}
		await writeRun(self, { ...row, wait: next.parts[part] ?? run.wait });
	}
	if (networks) await writeNetworks(self, driver, networks.rows, networks.renamed);

	// Announced once this action has committed, and not at all when it rolls back.
	if (changed.length) await self.host.state.changed("network-sighting", { ids: changed });
	await self.host.state.changed("network-source", { ids: [written.id] });
	return true;
}

/** An error as a code. Its text can hold what was being stored, names and addresses too, so it goes nowhere. */
function codeOf(err) {
	for (let at = err, depth = 0; at && depth < 5; at = at.cause, depth++) if (typeof at.code === "string" && /^[\w-]{1,40}$/.test(at.code)) return at.code;
	return "unknown";
}

/**
 * The job's look at one driver: done at once when nothing is due. When it can't store, the driver waits as after any
 * other failure, and only a code is logged.
 * @param {string} id
 */
export async function round(self, id) {
	const entry = get(id);
	if (!entry) return;
	const m = memo(id);
	const { number, reads } = m;
	try {
		await look(self, entry, m, { number, reads });
	} catch (err) {
		console.warn(`[networks] driver ${id}: not stored: ${codeOf(err)}`);
		if (m.number !== number) return;
		const held = { source: null, rows: [], unstored: missed(m.unstored, Date.now()) };
		m.unstored = (m.reads === reads ? held : ended("read", held)).unstored;
	}
}

async function look(self, entry, m, { number, reads }) {
	const { id } = entry;
	const current = () => m.number === number;
	const held = m.applied === number ? await waits(self, id) : await store(self, "registered", id);
	if (!current()) return;
	m.applied = number;
	const parts = due({ ...held, now: Date.now() });
	if (!parts.length) return;
	const heard = await self.host.actions.outside(() => listen(self, entry, parts));
	// Nothing outside the action changes before it has committed: a conflict runs it again from the start.
	const stored = await self.host.actions.run("networks.settle", () => current() && keep(self, entry, parts, heard));
	if (!stored) return;
	m.unstored = null;
	m.capabilities = heard.capabilities ?? m.capabilities;
	// "Read now" since it began: it ends the waits this answer has just set too.
	if (m.reads !== reads) await store(self, "read", id);
}
