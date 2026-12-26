/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/compose-reports.test.vitest.mjs
 *	@Date: 2026-12-25T14:01:47-08:00 (1798236107)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T14:19:56-08:00 (1798237196)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview Reading the sources on a composed host (CLDMV/digby#19): when each driver is asked, what of an answer is
 * stored, and what an answer that comes too late changes. Only `Date` is faked unless a row says so.
 */

import { inspect } from "node:util";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "@cldmv/rummage/testing";
import { descriptor } from "./helpers/driver-standin.mjs";
import { MIN, HOUR, device, failed, many, network } from "./helpers/reports.mjs";
import { act, announced, clock, compose, devices, enable, gate, listed, missing, pass, records, refused, round, script, sightings, source, table, until, writeDriver } from "./helpers/composed.mjs";

const ALL = ["networks", "devices", "routes", "dns"];
const SECOND = 1000;

let acmeDir;
let betaDir;
let t;
let acme;
let beta;

beforeAll(() => {
	acmeDir = writeDriver("acme");
	betaDir = writeDriver("beta");
});
beforeEach(() => {
	clock();
	acme = script("acme");
	beta = script("beta");
});
afterEach(async () => {
	await t?.close();
	t = null;
	vi.useRealTimers();
});

const start = async (options = {}) => (t = await compose({ packages: [acmeDir], ...options }));
const restart = async (options) => {
	await t.close();
	return start(options);
};
const calls = () => acme.calls.report.length;
const stored = () => ["networks__sighting", "networks__run", "networks__source"].map((name) => table(t, name)).concat([records(t)]);

/** No call after `ms - 1 s`, one after `ms`. */
async function asksAfter(s, id, ms, restartWith = null) {
	const before = s.calls.report.length;
	if (restartWith) await restart(restartWith);
	await round(t, id, ms - SECOND);
	expect(s.calls.report.length).toBe(before);
	await round(t, id, SECOND);
	expect(s.calls.report.length).toBe(before + 1);
}

describe("another source", () => {
	it("row 8: nothing of another console is stored and nothing goes; the old one again clears it", { timeout: 120_000 }, async () => {
		await start();
		await round(t);
		const before = sightings(t, "devices");
		acme.source = "c-2";
		acme.rows.devices = [device(9)];
		await round(t);
		expect(sightings(t, "devices")).toEqual(before);
		expect(await source(t)).toMatchObject({ other: "c-2", ok: false });
		acme.source = "c-1";
		acme.rows.devices = many(device, 3);
		await round(t);
		expect((await source(t)).other).toBe(null);
		expect(await missing(t)).toEqual([]);
	});

	it("row 9: a source a person takes over is believed at once, only for its first answer, also after a restart", { timeout: 120_000 }, async () => {
		const dir = scratchDir("networks-restart-");
		await start({ dir });
		acme.rows.devices = many(device, 12);
		await round(t);
		acme.source = "c-2";
		acme.rows.devices = many(device, 2);
		await round(t);
		expect(await refused(act(t, "source.accept", { driver: "acme", other: "c-3" }))).toBe("invalid-field");
		expect((await source(t)).other).toBe("c-2");
		await act(t, "source.accept", { driver: "acme", other: "c-2" });
		await restart({ dir });
		await round(t);
		expect(await missing(t)).toHaveLength(10);
		acme.rows.devices = many(device, 12);
		await round(t);
		acme.rows.devices = many(device, 2);
		await round(t);
		expect(await missing(t)).toEqual([]);
	});

	it("row 10: an answer without a source id goes on, and the known one stays", { timeout: 120_000 }, async () => {
		await start();
		await round(t);
		acme.source = null;
		acme.rows.devices = many(device, 4);
		await round(t);
		expect(await listed(t, "d-4")).toBeTruthy();
		expect((await source(t)).other).toBe(null);
		acme.source = "c-2";
		await round(t);
		expect((await source(t)).other).toBe("c-2");
	});
});

describe("when a driver is asked again", () => {
	it("row 11: a refused key holds the whole driver an hour, unreachable 1, 2, 5, 15, 15 minutes, both across a restart", { timeout: 180_000 }, async () => {
		const dir = scratchDir("networks-waits-");
		const both = { dir, packages: [acmeDir, betaDir] };
		await start(both);
		await round(t, "acme", 0);
		await round(t, "beta", 0);
		acme.parts.devices = failed("refused-key");
		await round(t, "acme", 61 * SECOND);
		expect(acme.calls.report.at(-1)).toEqual(["devices"]);
		const waiting = (await source(t)).parts;
		expect([waiting.networks.state, waiting.networks.reason]).toEqual(["complete", "refused-key"]);
		const count = calls();
		await round(t, "acme", 10 * MIN);
		expect(calls()).toBe(count);
		await asksAfter(acme, "acme", 50 * MIN, both);
		expect(acme.calls.report.at(-1)).toEqual(ALL);

		beta.parts = Object.fromEntries(ALL.map((part) => [part, failed("unreachable")]));
		await round(t, "beta", 0);
		for (const [i, minutes] of [1, 2, 5, 15, 15].entries()) await asksAfter(beta, "beta", minutes * MIN, i === 2 ? both : null);
	});

	it("row 12: a changed certificate is not tried again until the driver says it has changed", { timeout: 120_000 }, async () => {
		await start();
		await round(t);
		acme.parts.devices = failed("certificate-changed");
		await round(t);
		const count = calls();
		await round(t, "acme", 24 * HOUR);
		expect(await act(t, "source.read", { driver: "acme" })).toEqual({ reason: "certificate-changed" });
		await round(t);
		expect(calls()).toBe(count);
		delete acme.parts.devices;
		await t.api.networks.driver.acme.changed("acme");
		await round(t, "acme", 0);
		expect(calls()).toBe(count + 1);
		expect((await source(t)).parts.devices.state).toBe("complete");
	});

	it("row 14: one part without the right leaves the others at their pace", { timeout: 120_000 }, async () => {
		await start();
		await round(t);
		acme.parts.devices = failed("right-missing");
		await round(t, "acme", 61 * SECOND);
		await round(t, "acme", 10 * MIN);
		expect(acme.calls.report.at(-1)).toEqual(["networks", "routes", "dns"]);
	});

	it("row 15: a driver that hangs doesn't hold up another", { timeout: 120_000 }, async () => {
		await start({ packages: [acmeDir, betaDir] });
		const held = gate();
		acme.report = (parts) => held.held.then(() => acme.answer(parts));
		pass(11 * MIN);
		const first = t.scheduler.run("networks.read.acme");
		await until(() => calls() === 1);
		for (let i = 0; i < 2; i++) {
			const before = beta.calls.report.length;
			const done = round(t, "beta", 11 * MIN).then(() => "done");
			const stuck = new Promise((resolve) => setTimeout(() => resolve("stuck"), 20_000));
			const how = await Promise.race([done, stuck]);
			if (how === "stuck") held.open();
			expect(how).toBe("done");
			expect(beta.calls.report.length).toBeGreaterThan(before);
		}
		expect(calls()).toBe(1);
		held.open();
		await first;
	});
});

describe("what ends a wait, and what is said of it", () => {
	const part = async (name) => {
		const { reason, next } = (await source(t)).parts[name];
		return { reason, next };
	};
	const none = (reason) => ({ state: "none", reason });
	const changed = () => t.api.networks.driver.acme.changed("acme");
	const readNow = () => act(t, "source.read", { driver: "acme" });

	it("row 45: Read now says that nothing is read when the changed certificate came from capabilities", { timeout: 120_000 }, async () => {
		await start();
		await round(t);
		acme.reads = Object.fromEntries(ALL.map((name) => [name, none("certificate-changed")]));
		await round(t);
		const count = acme.calls.capabilities;
		expect(await readNow()).toEqual({ reason: "certificate-changed" });
		await round(t, "acme", 24 * HOUR);
		expect(acme.calls.capabilities).toBe(count);
		expect(await part("devices")).toEqual({ reason: "certificate-changed", next: null });
		// Only the devices: the others are read, and the devices still say why they aren't.
		acme.reads = { ...Object.fromEntries(ALL.map((name) => [name, { state: "ready" }])), devices: none("certificate-changed") };
		await changed();
		await round(t, "acme", 0);
		const reports = calls();
		expect(await readNow()).toEqual({ reason: null });
		await round(t, "acme", 0);
		expect(acme.calls.report.slice(reports)).toEqual([["networks", "routes", "dns"]]);
		expect(await part("devices")).toEqual({ reason: "certificate-changed", next: null });
	});

	it("row 46: a registration while the driver is held is not lost, nor is a restart", { timeout: 240_000 }, async () => {
		const dir = scratchDir("networks-held-");
		await start({ dir });
		for (const again of [() => t.api.networks.driver.acme.join(descriptor("acme", { writes: false })), () => restart({ dir })]) {
			acme.reads.dns = none("not-configured");
			await round(t);
			expect(await part("dns")).toEqual({ reason: "not-configured", next: null });
			acme.parts.devices = failed("refused-key");
			await round(t, "acme", 61 * SECOND);
			acme.reads.dns = { state: "ready" };
			delete acme.parts.devices;
			await again();
			const count = calls();
			await round(t, "acme", 0);
			expect(calls()).toBe(count);
			await round(t, "acme", HOUR);
			expect(acme.calls.report.slice(count)).toEqual([ALL]);
		}
	});

	it("row 47: a source taken over is read at once, also after a changed certificate", { timeout: 120_000 }, async () => {
		await start();
		await round(t);
		acme.parts.devices = failed("certificate-changed");
		await round(t);
		delete acme.parts.devices;
		acme.source = "c-2";
		await changed();
		await round(t, "acme", 0);
		expect((await source(t)).other).toBe("c-2");
		expect((await part("devices")).reason).toBe(null);
		const count = calls();
		await act(t, "source.accept", { driver: "acme", other: "c-2" });
		await round(t, "acme", 0);
		expect(acme.calls.report.slice(count)).toEqual([ALL]);
		expect((await source(t)).other).toBe(null);
	});

	it("row 48: the page shows the longer wait and its reason, and a driver that is off as off", { timeout: 180_000 }, async () => {
		await start();
		await round(t);
		acme.parts.devices = failed("right-missing");
		await round(t, "acme", 61 * SECOND);
		const own = new Date(Date.now() + HOUR).toISOString();
		acme.parts.networks = failed("unreachable");
		await round(t, "acme", 10 * MIN);
		expect(await part("devices")).toEqual({ reason: "right-missing", next: own });
		expect(await part("networks")).toEqual({ reason: "unreachable", next: new Date(Date.now() + MIN).toISOString() });
		await enable(t, "acme", false);
		for (const name of ALL) expect(await part(name)).toEqual({ reason: "driver-off", next: null });
	});
});

describe("what of an answer is stored", () => {
	it("row 16: a row with an address that can't be read stays as it was; a range is written as its network", { timeout: 120_000 }, async () => {
		await start();
		acme.rows.devices = many(device, 12);
		await round(t);
		const third = sightings(t, "devices").find((row) => row.external === "d-3");
		acme.rows.devices = many(device, 12).filter((row) => row.id !== "d-4");
		acme.rows.devices[2] = device(3, { addresses: [{ value: "10.0.10.999", network: "n-1", fixed: false }] });
		acme.rows.networks = [network(1, { ranges: ["10.0.10.1/24"] })];
		await round(t);
		expect(await missing(t)).toEqual(["d-4"]);
		expect(sightings(t, "devices").find((row) => row.external === "d-3")).toEqual(third);
		expect((await source(t)).parts.devices.state).toBe("complete");
		expect(JSON.parse(sightings(t, "networks")[0].row).ranges).toEqual(["10.0.10.0/24"]);
	});

	it("row 17: when storing fails nothing is changed, and the next round succeeds", { timeout: 120_000 }, async () => {
		await start();
		await round(t);
		const before = stored();
		acme.rows.networks = [network(1, { name: "Renamed" })];
		acme.rows.devices = many(device, 4);
		// `throw`, not `reject`: both leaves aren't `async`, and there a `reject` never arrives (another error does).
		const off = t.fault("host.records.apply", { throw: "no store" });
		await round(t);
		expect(stored()).toEqual(before);
		off();
		await round(t);
		expect(records(t)[0].name).toBe("Renamed");
		expect(sightings(t, "devices")).toHaveLength(4);

		// A registration that ends a wait isn't lost when that round can't be stored.
		acme.parts = Object.fromEntries(ALL.map((part) => [part, failed("not-configured")]));
		await round(t);
		const count = calls();
		const broken = t.fault("host.state.changed", { throw: "no store" });
		acme.parts = {};
		await t.api.networks.driver.acme.join(descriptor("acme", { writes: false }));
		await round(t, "acme", 0);
		broken();
		await round(t, "acme", MIN);
		expect(calls()).toBe(count + 2);
	});

	it("row 52: a driver whose answers can't be stored isn't asked at every look, and the log holds nothing of them", { timeout: 180_000 }, async () => {
		await start();
		await round(t);
		const said = [];
		const spies = ["log", "info", "warn", "error"].map((name) => vi.spyOn(console, name).mockImplementation((...args) => said.push(inspect(args, { depth: 9 }))));
		const values = 'params: {"name":{"reported":"device-1"},"mac":"00:00:5e:00:53:01"}';
		const off = t.fault("host.state.changed", { throw: Object.assign(new Error(`Failed query: update\n${values}`), { params: [values] }) });
		try {
			const count = calls();
			await round(t);
			expect(calls()).toBe(count + 1);
			for (let look = 0; look < 11; look++) await round(t, "acme", 5 * SECOND);
			expect(calls()).toBe(count + 1);
			expect(await source(t)).toMatchObject({ ok: false, parts: { devices: { state: "complete", reason: "unknown" } } });
			await round(t, "acme", 5 * SECOND);
			expect(calls()).toBe(count + 2);
			await round(t, "acme", 119 * SECOND);
			expect(calls()).toBe(count + 2);
			// "Read now" ends this wait too, and the next failure waits longer still.
			expect(await act(t, "source.read", { driver: "acme" })).toEqual({ reason: null });
			await round(t, "acme", 0);
			expect(calls()).toBe(count + 3);
			await round(t, "acme", 299 * SECOND);
			expect(calls()).toBe(count + 3);
			off();
			await round(t, "acme", SECOND);
			expect(calls()).toBe(count + 4);
			expect(await source(t)).toMatchObject({ ok: true, parts: { devices: { state: "complete", reason: null } } });
		} finally {
			off();
			for (const spy of spies) spy.mockRestore();
		}
		const lines = said.join("\n");
		// `unknown`: it was this error, which has no code, and no other.
		expect(lines).toContain("[networks] driver acme: not stored: unknown");
		for (const private_ of ["device-1", "00:00:5e"]) expect(lines).not.toContain(private_);
	});

	it("row 53: what is too long, too much or no time isn't stored, and takes nothing away", { timeout: 120_000 }, async () => {
		await start();
		const long = "x".repeat(1025);
		acme.rows.devices = [
			device(1, { name: { given: null, reported: long, full: "n".repeat(1024) }, seen: "yesterday", tags: [long, ...Array.from({ length: 299 }, (_, i) => `t-${i}`)] }),
			device(2, { id: "d".repeat(257) }),
			device(3)
		];
		await round(t);
		const found = () => sightings(t, "devices").map(({ external, gone }) => [external, gone]).sort();
		const run = () => table(t, "networks__run").find((row) => row.part === "devices");
		expect(found()).toEqual([["d-1", null], ["d-3", null]]);
		expect(run()).toMatchObject({ state: "partial", reason: "rows-dropped" });
		const row = JSON.parse(sightings(t, "devices").find((item) => item.external === "d-1").row);
		expect(row).toMatchObject({ name: { reported: null, full: "n".repeat(1024) }, seen: null });
		expect([row.tags.length, row.tags[0]]).toEqual([255, "t-0"]);

		acme.rows.devices = many(device, 10_001);
		await round(t);
		expect(found()).toEqual([["d-1", null], ["d-3", null]]);
		expect(run()).toMatchObject({ state: "failed", reason: "shape" });
	});

	it("row 18: a sighting that changes 100 times leaves no history", { timeout: 300_000 }, async () => {
		await start();
		await round(t);
		const count = () => [t.storage.raw.prepare("SELECT COUNT(*) AS n FROM store__versions").get().n, t.storage.raw.prepare("SELECT COUNT(*) AS n FROM store__records").get().n];
		const before = count();
		for (let i = 0; i < 100; i++) {
			acme.rows.devices = [device(1, { tags: [`t-${i}`] }), device(2), device(3)];
			await round(t, "acme", 61 * SECOND);
		}
		expect(JSON.parse(sightings(t, "devices").find((row) => row.external === "d-1").row).tags).toEqual(["t-99"]);
		expect(count()).toEqual(before);
	});

	it("row 29: every address is listed in one written form", { timeout: 120_000 }, async () => {
		await start();
		const at = (value) => [{ value, network: "n-1", fixed: false }];
		acme.rows.devices = [
			device(1, { addresses: at("::ffff:10.0.10.5") }),
			device(2, { addresses: at("64:ff9b::a00:a05") }),
			device(3, { addresses: at("2001:db8::5"), hints: { addresses: ["2001:DB8:0::5"] } })
		];
		acme.rows.networks = [network(1, { gateway: "::ffff:10.0.1.1", dns: { servers: ["dns.example.com"], automatic: false, domain: null } })];
		await round(t);
		expect((await listed(t, "d-1")).addresses[0].value).toBe("10.0.10.5");
		expect((await listed(t, "d-2")).addresses[0].value).toBe("64:ff9b::a00:a05");
		const third = await listed(t, "d-3");
		expect([third.addresses[0].value, ...third.hints.addresses]).toEqual(["2001:db8::5", "2001:db8::5"]);
		const row = JSON.parse(sightings(t, "networks")[0].row);
		expect([row.gateway, row.dns.servers]).toEqual(["10.0.1.1", ["dns.example.com"]]);
	});
});

describe("an answer that is slow, unreadable or out of date", () => {
	/** Run `work` with the timers faked too, at the same moment. */
	async function faked(work) {
		const now = Date.now();
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
		vi.setSystemTime(now);
		try {
			await work();
		} finally {
			const then = Date.now();
			vi.useRealTimers();
			vi.useFakeTimers({ toFake: ["Date"] });
			vi.setSystemTime(then);
		}
	}

	/** Let what is left of a round end: its store calls, and at most 5 seconds more of the faked timers. */
	async function finish(done) {
		for (let i = 0; i < 100 && !done(); i++) {
			await until(done, 2000).catch(() => {});
			if (!done()) await vi.advanceTimersByTimeAsync(50);
		}
	}

	it("row 35: a report that never answers is given up after 2 minutes, and its answer counts no more", { timeout: 120_000 }, async () => {
		await start();
		await round(t);
		const before = sightings(t, "devices");
		const held = gate();
		acme.report = (parts) => held.held.then(() => ({ source: { id: "c-1" }, parts: Object.fromEntries(parts.map((part) => [part, { state: "complete", rows: part === "devices" ? [device(9)] : [] }])) }));
		pass(61 * SECOND);
		let done = false;
		await faked(async () => {
			const count = calls();
			t.scheduler.run("networks.read.acme").then(() => (done = true));
			await until(() => calls() > count);
			await vi.advanceTimersByTimeAsync(2 * MIN + SECOND);
			await finish(() => done);
		});
		try {
			expect(done).toBe(true);
			expect((await source(t)).parts.devices).toMatchObject({ state: "failed", reason: "driver-error" });
			expect(sightings(t, "devices")).toEqual(before);
			acme.report = null;
			acme.rows.devices = many(device, 4);
			await round(t, "acme", 61 * SECOND);
			expect(sightings(t, "devices")).toHaveLength(4);
			const after = stored();
			const announcements = announced(t, "network-sighting").length;
			held.open();
			for (let i = 0; i < 500; i++) await new Promise((resolve) => setImmediate(resolve));
			expect(stored()).toEqual(after);
			expect(announced(t, "network-sighting")).toHaveLength(announcements);
		} finally {
			held.open();
		}
	});

	it("row 36: capabilities that take 4 seconds don't count against the action's 2", { timeout: 120_000 }, async () => {
		await start({ actions: { deadlineMs: 2000 } });
		acme.capabilities = () => new Promise((resolve) => setTimeout(() => resolve(acme.can()), 4000));
		pass(11 * MIN);
		let done = false;
		await faked(async () => {
			t.scheduler.run("networks.read.acme").then(() => (done = true));
			await until(() => acme.calls.capabilities > 0);
			await vi.advanceTimersByTimeAsync(4 * SECOND);
			await finish(() => done);
		});
		expect(done).toBe(true);
		expect((await source(t)).parts.devices?.state).toBe("complete");
	});

	it("row 37: an answer that can't be copied fails what was asked and removes nothing", { timeout: 180_000 }, async () => {
		await start({ packages: [acmeDir, betaDir] });
		await round(t, "acme", 0);
		acme.source = "c-2";
		await round(t);
		const before = sightings(t, "devices").filter((row) => row.driver === "acme");
		const old = (await source(t)).parts;
		acme.report = () => ({ source: { id: "c-3" }, parts: {}, refresh: () => {} });
		await round(t, "acme", 61 * SECOND);
		const now = await source(t);
		expect(now.parts.devices).toMatchObject({ state: "failed", reason: "shape" });
		expect([now.parts.networks, now.parts.dns]).toEqual([old.networks, old.dns]);
		expect(now.other).toBe("c-2");
		expect(sightings(t, "devices").filter((row) => row.driver === "acme")).toEqual(before);

		beta.capabilities = () => ({ version: "1", reads: {}, refresh: () => {} });
		beta.calls.report.length = 0;
		await round(t, "beta");
		expect(beta.calls.report).toEqual([]);
		for (const minutes of [1, 2, 5]) {
			const count = beta.calls.capabilities;
			await round(t, "beta", minutes * MIN - SECOND);
			expect(beta.calls.capabilities).toBe(count);
			await round(t, "beta", SECOND);
			expect(beta.calls.capabilities).toBe(count + 1);
		}

		beta.capabilities = null;
		beta.reads.routes = { state: "none", reason: "needs-login" };
		await round(t, "beta", HOUR);
		expect(beta.calls.report.at(-1)).toEqual(["networks", "devices", "dns"]);
		const count = beta.calls.capabilities;
		await round(t, "beta", 61 * SECOND);
		expect(beta.calls.report.at(-1)).toEqual(["devices"]);
		await round(t, "beta", 5 * SECOND);
		expect(beta.calls.capabilities).toBe(count + 1);
		expect((await source(t, "beta")).parts.routes).toMatchObject({ state: "failed", reason: "needs-login" });
	});

	/** Start a round whose report waits, do `meanwhile`, then let it answer. */
	async function during(answer, meanwhile) {
		const held = gate();
		acme.report = (parts) => held.held.then(() => answer(parts));
		pass(11 * MIN);
		const count = calls();
		const running = t.scheduler.run("networks.read.acme");
		await until(() => calls() > count);
		await meanwhile();
		acme.report = null;
		held.open();
		await running;
	}

	it("row 38: what answers after the driver changed or registered again is dropped; Read now is not lost", { timeout: 180_000 }, async () => {
		await start();
		await round(t);
		const facts = () => [sightings(t, "devices"), table(t, "networks__run").map(({ part, tried, state, reason }) => ({ part, tried, state, reason }))];
		const refusedKey = (parts) => ({ source: { id: "c-1" }, parts: Object.fromEntries(parts.map((part) => [part, failed("refused-key")])) });

		let before = facts();
		await during(refusedKey, () => t.api.networks.driver.acme.changed("acme"));
		expect(facts()).toEqual(before);
		let count = calls();
		await round(t, "acme", 0);
		expect(calls()).toBe(count + 1);

		before = facts();
		const fewer = (parts) => ({ source: { id: "c-1" }, parts: Object.fromEntries(parts.map((part) => [part, { state: "complete", rows: part === "devices" ? many(device, 2) : acme.rows[part] }])) });
		await during(fewer, () => t.api.networks.driver.acme.join(descriptor("acme", { writes: false })));
		expect(facts()).toEqual(before);

		const unreachable = (parts) => ({ source: { id: "c-1" }, parts: Object.fromEntries(parts.map((part) => [part, failed("unreachable")])) });
		await during(unreachable, () => act(t, "source.read", { driver: "acme" }));
		count = calls();
		await round(t, "acme", 0);
		expect(calls()).toBe(count + 1);
		expect((await devices(t)).devices).toHaveLength(3);
	});

	/** Hold the job's look while it reads the driver's waits, do `meanwhile`, then let it go on. */
	async function duringLook(meanwhile) {
		const held = gate();
		let reading = false;
		const later = (query) => ({
			where: (term) => later(query.where(term)),
			all: async () => {
				const rows = await query.all();
				reading = true;
				await held.held;
				return rows;
			}
		});
		const off = t.fault("host.storage.db", {
			times: 1,
			when: (_, { caller }) => caller === "@cldmv/digby-ext-networks",
			answer: (db) => ({ select: () => ({ from: (from) => later(db.select().from(from)) }) })
		});
		try {
			const looking = t.scheduler.run("networks.read.acme");
			await until(() => reading);
			await meanwhile();
			held.open();
			await looking;
		} finally {
			held.open();
			off();
		}
	}
	const join = () => t.api.networks.driver.acme.join(descriptor("acme", { writes: false }));

	it("row 49: a registration during a look is applied by the next one", { timeout: 120_000 }, async () => {
		await start();
		acme.parts = Object.fromEntries(ALL.map((part) => [part, failed("not-configured")]));
		await round(t);
		acme.parts = {};
		const count = calls();
		await duringLook(join);
		await round(t, "acme", 0);
		expect(calls()).toBe(count + 1);
	});

	it("row 50: a look that is out of date asks nothing and stores nothing", { timeout: 120_000 }, async () => {
		await start();
		await round(t);
		for (const event of [join, () => t.api.networks.driver.acme.changed("acme")]) {
			pass(11 * MIN);
			const facts = () => [sightings(t, "devices"), table(t, "networks__run").map(({ part, tried, state, reason }) => ({ part, tried, state, reason }))];
			const before = facts();
			const count = acme.calls.capabilities;
			await duringLook(event);
			expect(acme.calls.capabilities).toBe(count);
			expect(facts()).toEqual(before);
			await round(t, "acme", 0);
			expect(acme.calls.report.at(-1)).toEqual(ALL);
			expect(acme.calls.capabilities).toBe(count + 1);
		}
	});
});
