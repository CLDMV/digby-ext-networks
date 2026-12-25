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
 * ONE ROUND FOR ONE DRIVER (CLDMV/digby#19): ask, settle, store, announce. Waits are only ever in the store: an event is
 * applied to them there (`happened`), and each look reads them there. In memory is what a restart brings again or may
 * forget: that a driver has registered, and which round is the one being waited for.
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
import { readRuns, readSightings, readSource, writeRun, writeSightings, writeSource } from "./store.mjs";
import { after, due, ended, refused } from "./wait.mjs";

/** How often a driver's job looks whether something is due, in milliseconds. */
const LOOK = 5_000;

const _memo = new Map(); // driver id → { running, registered, capabilities }
const _jobs = new Map(); // driver id → the job's handle
let _host = null; // what `begin` captured

function memo(id) {
	if (!_memo.has(id)) _memo.set(id, { running: null, registered: false, capabilities: null });
	return _memo.get(id);
}

/** The stored source row and run rows of a driver. */
async function waits(driver) {
	return { source: await readSource(driver), rows: await readRuns({ driver }) };
}

/** The round that is running for this driver no longer counts: its answer is out of date. */
function forget(id) {
	memo(id).running = null;
}

/**
 * An event: what it ends of the driver's waits is stored at once. A running round was asked before it. After "Read now"
 * its answer still counts, but not its waits; after the others it is dropped.
 * @param {"registered"|"read"|"changed"} event
 * @param {string} id — the driver
 * @returns {Promise<{ source: object|null, rows: object[] }>} the waits as they are now
 */
export async function happened(event, id) {
	const { running } = memo(id);
	if (event !== "read") forget(id);
	else if (running) running.read = true;
	return self.host.actions.run("networks.event", async () => {
		const before = await waits(id);
		const now = ended(event, before);
		if (now.source?.wait !== before.source?.wait) await writeSource(now.source);
		for (const [i, row] of now.rows.entries()) if (row.wait !== before.rows[i].wait) await writeRun(row);
		return now;
	});
}

/**
 * "Read now": the job's next look reads what this could end the wait of.
 * @returns {Promise<string|null>} why nothing will be read, or null when something will
 */
export async function readNow(id) {
	return refused({ ...(await happened("read", id)), now: Date.now() });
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
	// Stored by the job's first look: a registration can't wait for the store.
	memo(id).registered = true;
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
	const held = await waits(driver);
	const stored = held.source ?? { driver, kind: entry.kind, source: null, other: null, since: null, wait: null };
	const outcomes = outcomesOf(parts, heard);
	const next = after({ source: stored, rows: held.rows, outcomes, kind: entry.kind, pauses: await pauses(), now });

	const reported = heard.report?.source.id ?? null;
	const who = whose({ stored, id: reported });
	const source = { ...stored, kind: entry.kind, wait: next.driver };
	if (who === "first") source.source = reported;
	if (who === "first" || who === "same") source.other = null;
	if (who === "other") source.other = reported;
	const written = await writeSource(source);

	const changed = [];
	let networks = null;
	for (const part of parts) {
		const run = held.rows.find((row) => row.part === part) ?? { driver, part, tried: null, complete: null, state: null, reason: null, wait: null, shrunk: null };
		const outcome = outcomes[part];
		let row = { ...run, tried: at, state: outcome.state, reason: outcome.reason };
		// Somebody else answered: how the try went is told, but nothing of it is stored and nothing goes.
		if (who !== "other") {
			const have = await readSightings({ driver, part });
			const result = settle({ name: part, part: outcome, have, run, now, trust: trusted(stored, run) });
			await writeSightings(driver, part, result);
			if (part === "networks") networks = { rows: outcome.rows, renamed: result.renamed };
			row = result.run;
			changed.push(...result.ids);
		}
		await writeRun({ ...row, wait: next.parts[part] ?? run.wait });
	}
	if (networks) await writeNetworks(driver, networks.rows, networks.renamed);

	// Announced once this action has committed, and not at all when it rolls back.
	if (changed.length) await self.host.state.changed("network-sighting", { ids: changed });
	await self.host.state.changed("network-source", { ids: [written.id] });
	return true;
}

/**
 * The job's look at one driver: done at once when nothing is due.
 * @param {string} id
 */
export async function round(id) {
	const entry = get(id);
	if (!entry) return;
	const m = memo(id);
	const held = m.registered ? await happened("registered", id) : await waits(id);
	m.registered = false;
	const parts = due({ ...held, now: Date.now() });
	if (!parts.length) return;
	const running = { read: false };
	m.running = running;
	const heard = await self.host.actions.outside(() => listen(entry, parts));
	// Nothing outside the action changes before it has committed: a conflict runs it again from the start.
	const stored = await self.host.actions.run("networks.settle", () => m.running === running && keep(entry, parts, heard));
	if (!stored) return;
	m.capabilities = heard.capabilities ?? m.capabilities;
	// "Read now" while it ran: it ends the waits this answer has just set too.
	if (running.read) await happened("read", id);
}
