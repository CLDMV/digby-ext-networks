/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/run-random.test.vitest.mjs
 *	@Date: 2026-12-25T14:38:22-08:00 (1798238302)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T14:38:22-08:00 (1798238302)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview Random runs of the real `round` over a made-up store and driver (CLDMV/digby#19). Events arrive between
 * the looks, while a look reads the waits, while the driver is asked and while its answer is being stored. After every
 * look the stored waits are the simple model's. Two faults have to be found by the same check.
 */

import { isDeepStrictEqual } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { HOUR, MIN, T0, drawing } from "./helpers/reports.mjs";
import { DECIDED, PARTS, model } from "./helpers/waits.mjs";

/** What the made-up store, driver and actions of the run in progress do. */
const world = vi.hoisted(() => ({ now: null }));

vi.mock("@cldmv/rummage/runtime", () => ({
	self: { host: { actions: { run: (name, fn) => world.now.run(name, fn), outside: (fn) => fn() }, state: { changed: async () => {} } }, wire: { address: {} } }
}));
vi.mock("../src/lib/drivers.mjs", () => ({
	get: () => world.now.entry,
	list: () => [],
	watch: (watcher) => (world.now.watcher = watcher),
	ask: async (id, leaf) => world.now.ask(leaf)
}));
vi.mock("../src/lib/store.mjs", () => ({
	readSource: async () => structuredClone(world.now.source),
	readRuns: async () => world.now.readRuns(),
	readSightings: async () => [],
	writeSightings: async () => {},
	writeRun: async (row) => world.now.write(() => world.now.runs.set(row.part, structuredClone(row))),
	writeSource: async (row) => {
		const made = { id: "s-1", ...structuredClone(row) };
		world.now.write(() => (world.now.source = made));
		return made;
	}
}));

const { begin, end, happened, readNow, round } = await import("../src/lib/run.mjs");

const SEED = 20261227;
const RUNS = 400;
const STEPS = 40;
const ID = "acme";
const ENTRY = Object.freeze({ id: ID, kind: "lan", writes: false });
const CODES = Object.keys(DECIDED).map((code) => (code === "null" ? null : code));
const EVENTS = ["registered", "registered", "read", "changed", "off"];
/** Where in a look the events of a step arrive. */
const PLACES = ["reading", "asking", "storing"];

/** One run: the steps, decided before anything reads them. */
function makeRun(random) {
	const pick = (list) => list[Math.floor(random() * list.length)];
	const outcome = () => {
		const state = pick(["complete", "partial", "failed", "failed"]);
		const unasked = state === "failed" && random() < 0.4;
		const said = state === "complete" ? null : state === "partial" ? "detail-failed" : pick(["not-configured", "certificate-changed", ...CODES]);
		// A report that gives no reason for a failure gets `unknown`; only `capabilities` may leave it out.
		const reason = state === "failed" && !unasked ? (said ?? "unknown") : said;
		return { state, reason, unasked, retry: reason === "rate-limited" && !unasked && random() < 0.5 ? { after: 30 } : null };
	};
	const answer = () => {
		const same = random() < 0.4 ? outcome() : null;
		return Object.fromEntries(PARTS.map((part) => [part, same ?? outcome()]));
	};
	return Array.from({ length: 1 + Math.floor(random() * STEPS) }, () => ({
		pass: pick([0, 5000, MIN, 15 * MIN, HOUR]),
		before: random() < 0.25 ? [pick(EVENTS)] : [],
		place: pick(PLACES),
		during: random() < 0.5 ? Array.from({ length: pick([1, 1, 2]) }, () => pick(EVENTS)) : [],
		// The driver as a whole gives no answer, from one of the two calls.
		silent: random() < 0.1 ? pick(["capabilities", "report"]) : null,
		outcomes: answer()
	}));
}

/** The faults, each something around `round` that doesn't do its part. */
const FAULTS = ["a registration during a look isn't heard", "what an event ends isn't stored"];

/** The store, the driver and the actions of one run: one action at a time, as the real store does it. */
function makeWorld(fault) {
	let last = Promise.resolve();
	const made = {
		entry: null,
		watcher: null,
		source: null,
		runs: new Map(),
		action: null,
		step: null,
		arrived: null, // called with the place a look has reached
		asked: 0,
		run(name, fn) {
			const mine = last.then(async () => {
				made.action = name;
				try {
					return await fn();
				} finally {
					made.action = null;
				}
			});
			last = mine.catch(() => {});
			return mine;
		},
		write(fn) {
			if (fault !== FAULTS[1] || made.action !== "networks.event") fn();
		},
		readRuns() {
			// What is read is what was there before the events that arrive now.
			const rows = structuredClone([...made.runs.values()]);
			made.arrived?.(made.action === "networks.settle" ? "storing" : "reading");
			return rows;
		},
		ask(leaf) {
			made.asked++;
			made.arrived?.("asking");
			const { silent, outcomes } = made.step;
			if (silent === leaf) return { reason: "driver-error" };
			if (leaf === "capabilities") return { answer: { reads: Object.fromEntries(PARTS.map((part) => [part, outcomes[part].unasked ? { state: "none", reason: outcomes[part].reason } : { state: "ready" }])) } };
			return { answer: { source: { id: "c-1" }, parts: Object.fromEntries(PARTS.map((part) => [part, { ...outcomes[part], rows: [] }])) } };
		}
	};
	return made;
}

const plain = (wait) => ({ end: wait.until === null ? 0 : wait.until.startsWith("9999") ? Infinity : Date.parse(wait.until), reason: wait.reason, tries: wait.tries });

/** What is wrong in one run, or null. */
async function check(steps, fault = null) {
	const real = makeWorld(fault);
	world.now = real;
	const simple = model();
	let on = false;
	let pending = false; // a registration no look has applied yet
	let looking = false;
	let now = T0;
	let waiting = [];

	/** An event as the real thing gets it. A driver that is off can only register. */
	const fire = (name) => {
		if (name === "registered") {
			real.entry = ENTRY;
			if (fault !== FAULTS[0] || !looking) real.watcher(ID, true);
		} else if (!real.entry) return;
		else if (name === "off") {
			real.entry = null;
			real.watcher(ID, false);
		} else waiting.push(name === "read" ? readNow(ID) : happened("changed", ID));
	};
	/** The same event in the model. */
	const mirror = (name) => {
		if (name === "registered") on = pending = true;
		else if (on && name === "off") on = false;
		else if (on) simple.event(name);
	};
	const settled = async () => {
		await Promise.all(waiting);
		waiting = [];
	};

	begin({ every: () => ({ cancel() {} }), round: () => {}, setting: async () => null });
	try {
		fire("registered");
		mirror("registered");
		for (const [i, step] of steps.entries()) {
			now += step.pass;
			vi.setSystemTime(now);
			for (const name of step.before) {
				fire(name);
				mirror(name);
				await settled();
			}

			let left = step.during;
			const arrive = () => {
				const events = left;
				left = [];
				for (const name of events) fire(name);
			};
			Object.assign(real, { step, asked: 0, arrived: (place) => place === step.place && arrive() });
			looking = true;
			await round(ID);
			looking = false;
			real.arrived = null;
			arrive(); // the look never got to that place
			await settled();

			let asked = [];
			if (on) {
				if (pending) simple.event("registered");
				pending = false;
				asked = simple.due(now);
			}
			// Before the answer is being stored, everything but "Read now" makes the look out of date.
			const early = step.place !== "storing";
			const dropped = asked.length > 0 && early && step.during.some((name) => name !== "read");
			if (dropped && step.place === "reading" && real.asked) return `${i}: asked, although the look is out of date`;
			if (asked.length && !dropped) {
				const reached = step.silent === "capabilities" || (step.silent === "report" && asked.some((part) => !step.outcomes[part].unasked));
				const silent = { state: "failed", reason: "driver-error", retry: null, unasked: false };
				if (early) for (const name of step.during) mirror(name);
				simple.answer(now, asked, reached ? Object.fromEntries(asked.map((part) => [part, silent])) : step.outcomes);
			}
			for (const name of step.during) mirror(name);

			const stored = Object.fromEntries([["driver", real.source?.wait], ...[...real.runs].map(([part, row]) => [part, row.wait])].filter(([, wait]) => wait).map(([who, wait]) => [who, plain(wait)]));
			if (!isDeepStrictEqual(stored, simple.waits())) return `${i}: ${step.place}, ${step.during.join("+") || "no event"}: other waits are stored`;
		}
		return null;
	} finally {
		end();
	}
}

describe("rounds with events at any moment, against the simple model", () => {
	const { random, draws, repeats } = drawing(SEED);
	const runs = Array.from({ length: RUNS }, () => makeRun(random));
	const different = new Set(runs.map((run) => JSON.stringify(run))).size;

	beforeAll(() => vi.useFakeTimers({ toFake: ["Date"] }));
	afterAll(() => vi.useRealTimers());

	it("row 51: 400 random runs with events during a look agree with the model, and the two built-in faults are found", { timeout: 300_000 }, async () => {
		const events = runs.flat().reduce((sum, step) => sum + step.during.length, 0);
		console.log(`row 51: seed ${SEED}, ${different} different runs of ${RUNS}, ${draws()} draws, ${events} events during a look`);
		expect(repeats()).toBe(0);
		expect(different).toBeGreaterThan(360);
		const wrong = [];
		for (const [i, run] of runs.entries()) {
			const found = await check(run);
			if (found) wrong.push([i, found]);
		}
		expect(wrong.slice(0, 5)).toEqual([]);
		for (const fault of FAULTS) {
			let found = null;
			for (const run of runs) if ((found = await check(run, fault))) break;
			console.log(`row 51: fault "${fault}" ${found ? "found" : "NOT found"}`);
			expect(found, fault).toBeTruthy();
		}
	});
});
