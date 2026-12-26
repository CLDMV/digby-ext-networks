/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/helpers/composed.mjs
 *	@Date: 2026-12-25T14:00:56-08:00 (1798236056)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T14:00:56-08:00 (1798236056)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview A composed host with `networks`, its store and made-up driver packages whose answers a test decides
 * (CLDMV/digby#19). The driver leaves call hooks on `globalThis`, which this test realm and the composed leaves share.
 */

import { createRequire } from "node:module";
import path from "node:path";
import { vi } from "vitest";
import { RUNTIME_IMPORT, composeTestHost } from "@cldmv/rummage/testing";
import { UUID } from "@cldmv/rummage/uuid";
import { descriptor, writeStandin } from "./driver-standin.mjs";
import { MIN, T0, device, network } from "./reports.mjs";

const req = createRequire(import.meta.url);
const rummage = path.dirname(req.resolve("@cldmv/rummage/package.json"));
const STORE = [path.join(rummage, "packages", "rummage-ext-store"), path.join(rummage, "packages", "rummage-ext-store-driver-sqlite")];

export const ADMIN = Object.freeze({ sub: "p_ada", email: "ada@example.com", deviceId: "d_ada", isAdmin: true, roles: [] });
export const MEMBER = Object.freeze({ sub: "p_bob", email: "bob@example.com", deviceId: "d_bob", isAdmin: false, roles: [] });

const shared = (globalThis.__digbyNetworksTest ??= { drivers: {}, seen: {} });

/** @returns {{ held: Promise<void>, open: Function }} something a driver can wait at */
export function gate() {
	let open;
	const held = new Promise((resolve) => (open = resolve));
	return { held, open };
}

/** Wait for a state of the composed host without a clock: its own work is promises and store calls. */
export async function until(done, rounds = 100_000) {
	for (let i = 0; i < rounds; i++) {
		if (await done()) return;
		await new Promise((resolve) => setImmediate(resolve));
	}
	throw new Error("until: it never happened");
}

/** Wait for what a real timer of the host sends, an announcement's window: at most 20 seconds. */
export async function eventually(done) {
	for (let i = 0; i < 1000; i++) {
		if (done()) return;
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	throw new Error("eventually: it never happened");
}

/**
 * What one made-up driver answers. A test sets `source`, `rows`, `reads`, `parts` (a part answered as given), or takes
 * over with `capabilities` / `report`.
 */
export function script(id) {
	const s = {
		source: "c-1",
		rows: { networks: [network(1)], devices: [device(1), device(2), device(3)], routes: [], dns: [] },
		reads: { networks: { state: "ready" }, devices: { state: "ready" }, routes: { state: "ready" }, dns: { state: "ready" } },
		parts: {},
		capabilities: null,
		report: null,
		calls: { capabilities: 0, report: [] }
	};
	s.can = () => ({ version: "9.4.0", reads: structuredClone(s.reads), writes: {} });
	s.answer = (parts) => ({
		source: { id: s.source },
		parts: Object.fromEntries(parts.map((part) => [part, structuredClone(s.parts[part] ?? { state: "complete", rows: s.rows[part] })]))
	});
	shared.drivers[id] = {
		capabilities() {
			s.calls.capabilities++;
			return s.capabilities ? s.capabilities() : s.can();
		},
		report(args) {
			const parts = [...args.parts];
			s.calls.report.push(parts);
			return s.report ? s.report(parts) : s.answer(parts);
		}
	};
	return s;
}

const rootLeaf = (id) => `import { self } from ${RUNTIME_IMPORT};

let off = null;

export function activate() {
	off = self.networks.driver.register(${JSON.stringify(descriptor(id, { writes: false }))});
}

export function deactivate() {
	off?.();
	off = null;
}

export function join(given) {
	return self.networks.driver.register(given);
}

export function changed(other) {
	return self.networks.driver.changed({ id: other });
}
`;

/** A made-up driver package whose two leaves answer what `script` of the same id says. */
export function writeDriver(id) {
	const hook = `globalThis.__digbyNetworksTest.drivers.${id}`;
	return writeStandin({
		id,
		writes: false,
		leaves: {
			[id]: rootLeaf(id),
			capabilities: `export default async function capabilities() {\n\treturn ${hook}.capabilities();\n}\n`,
			report: `export default async function report(args) {\n\treturn ${hook}.report(args);\n}\n`
		}
	});
}

/**
 * A package that is no driver. In a job of its own it reads both lists, and leaves what it got in `seen`.
 * @param {string} id
 * @param {string} name — its package name
 */
export function writeReader(id, name) {
	const text = `import { self } from ${RUNTIME_IMPORT};

export function activate() {
	const devices = self.networks.device.list;
	const sources = self.networks.source.list;
	const got = async (read) => {
		try {
			return { value: await read() };
		} catch (err) {
			return { code: err?.code ?? "none" };
		}
	};
	self.host.scheduler.every(3600000, async () => {
		globalThis.__digbyNetworksTest.seen.${id} = { devices: await got(devices), sources: await got(sources) };
	}, { name: "${id}.look" });
}

export function deactivate() {}
`;
	return writeStandin({ id, name, base: id, leaves: { [id]: text } });
}

/**
 * A package that is no driver. In a job of its own it writes the `mutation` a test left in `seen`, and leaves the code
 * it got there, null when it was let in.
 */
export function writeWriter(id, name) {
	const text = `import { self } from ${RUNTIME_IMPORT};

export function activate() {
	const apply = self.host.records.apply;
	self.host.scheduler.every(3600000, async () => {
		const mine = globalThis.__digbyNetworksTest.seen.${id};
		try {
			await apply(mine.mutation);
			mine.code = null;
		} catch (err) {
			mine.code = err?.code ?? "none";
		}
	}, { name: "${id}.write" });
}

export function deactivate() {}
`;
	return writeStandin({ id, name, base: id, leaves: { [id]: text } });
}

/** Have the package of `writeWriter` write, and answer the code it got. */
export async function writeAs(t, id, mutation) {
	shared.seen[id] = { mutation };
	await t.scheduler.run(`${id}.write`);
	return shared.seen[id].code;
}

export const seen = (id) => shared.seen[id];

/** Freeze `Date` at the suites' start. Timers stay real. */
export function clock() {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(T0);
}

export const pass = (ms) => vi.setSystemTime(Date.now() + ms);

/**
 * @param {object} [options]
 * @param {string[]} [options.packages] — the driver and reader folders
 * @param {string} [options.dir] — where the host database is kept, for a restart
 * @param {object} [options.actions]
 */
export function compose({ packages = [], dir = null, actions = {} } = {}) {
	return composeTestHost({
		ext: new URL("../..", import.meta.url),
		packages: [...STORE, ...packages],
		store: "sqlite",
		app: "digby",
		actions: { transactions: true, effects: true, ...actions },
		...(dir ? { storage: { dir } } : {})
	});
}

/** Switch a driver's package on or off. The host wants its extension id, and only answers when it did nothing. */
export async function enable(t, id, on) {
	const answer = await t.setEnabled(`digby.networks-driver-${id}`, on);
	if (!answer.ok || !answer.changed) throw new Error(`enable: ${id} was not switched: ${answer.reason ?? "it already was"}`);
}

/** The job's look at a driver, `later` milliseconds after the last thing. */
export async function round(t, id = "acme", later = 11 * MIN) {
	pass(later);
	await t.scheduler.run(`networks.read.${id}`);
}

export const devices = (t, who = ADMIN) => t.as(who).invoke("networks.device.list");
export const sources = (t, who = ADMIN) => t.as(who).invoke("networks.source.list");
export const source = async (t, id = "acme") => (await sources(t)).find((item) => item.id === id);
export const listed = async (t, external) => (await devices(t)).devices.find((item) => item.id === external);
export const act = (t, leaf, args, who = ADMIN) => t.actions.act(`networks.${leaf}`, [args], who);
/** The driver's ids of what counts as gone. */
export const missing = async (t) => (await devices(t)).devices.filter((item) => item.missing).map((item) => item.id).sort();

/** Every row of a table of the host database. */
export const table = (t, name) => t.storage.raw.prepare(`SELECT * FROM ${name} ORDER BY id`).all();
export const sightings = (t, part) => table(t, "networks__sighting").filter((row) => row.part === part);
export const records = (t) =>
	t.storage.raw
		.prepare("SELECT id, data FROM store__records WHERE record_type = 'network' AND deleted_at IS NULL ORDER BY id")
		.all()
		.map((row) => ({ ...JSON.parse(row.data), id: row.id }));

/** A person's write through the command bus, as the page makes it. */
export async function write(t, id, fields, who = ADMIN) {
	try {
		await t.as(who).invoke("records.apply", { opId: UUID.TB().toString(), recordType: "network", op: "update", id, fields });
		return null;
	} catch (err) {
		return { code: err?.code ?? null, field: err?.field ?? null };
	}
}

/** What was announced for a state type. */
export const announced = (t, type) => t.hostEvents.filter((e) => e.event === "event" && e.payload?.event === "data:changed" && e.payload.payload?.type === type).map((e) => e.payload.payload);

export async function refused(promise) {
	try {
		await promise;
		return null;
	} catch (err) {
		return err?.code ?? "none";
	}
}
