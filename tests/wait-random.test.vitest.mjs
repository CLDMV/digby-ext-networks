/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/wait-random.test.vitest.mjs
 *	@Date: 2026-12-25T14:30:55-08:00 (1798237855)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T14:30:55-08:00 (1798237855)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview Random runs of answers and events against a second, simple model of the waits (CLDMV/digby#19). At every
 * step each part is due, or has a time, or has a reason and an event that ends it. Four faults have to be found by the
 * same check.
 */

import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { after, due, ended, refused, told } from "../src/lib/wait.mjs";
import { HOUR, MIN, T0, drawing } from "./helpers/reports.mjs";
import { DECIDED, EVENTS, PARTS, lengthOf } from "./helpers/waits.mjs";

const SEED = 20261226;
const RUNS = 500;
const STEPS = 60;
const PAUSES = { lan: { devices: 60, other: 600 }, overlay: { devices: 300, other: 600 } };
const CODES = Object.keys(DECIDED).map((code) => (code === "null" ? null : code));

/** One run: the steps, decided before anything reads them. */
function makeRun(random) {
	const pick = (list) => list[Math.floor(random() * list.length)];
	const outcome = () => {
		const state = pick(["complete", "partial", "failed", "failed"]);
		const reason = state === "complete" ? null : state === "partial" ? "detail-failed" : random() < 0.2 ? "certificate-changed" : pick(CODES);
		return { state, reason, retry: reason === "rate-limited" && random() < 0.5 ? { after: pick([30, 7200]) } : null, unasked: state === "failed" && random() < 0.4 };
	};
	/** Often a driver gives every part the same answer. */
	const answer = () => {
		const same = random() < 0.3 ? outcome() : null;
		return Object.fromEntries(PARTS.map((part) => [part, same ?? outcome()]));
	};
	return Array.from({ length: 1 + Math.floor(random() * STEPS) }, () => ({
		pass: pick([0, 5000, MIN, 5 * MIN, 15 * MIN, HOUR, 24 * HOUR]),
		// Before the look, and while its reading runs.
		event: random() < 0.25 ? pick(EVENTS) : null,
		meanwhile: random() < 0.15 ? pick(EVENTS) : null,
		outcomes: answer()
	}));
}

/** The simple model: who is held (the driver, or a part) until when, and nothing else. */
function model() {
	const held = new Map(); // "driver" or a part → { end, reason, tries }
	const over = { end: 0, reason: null, tries: 0 };
	const of = (who) => held.get(who) ?? over;
	const strong = (hold) => hold.reason === "certificate-changed";
	/** The driver's, unless the part's lasts longer. */
	const holding = (part) => {
		const [a, b] = [of("driver"), of(part)];
		return b.end > a.end || (b.end === a.end && strong(b)) ? b : a;
	};
	return {
		due: (now) => PARTS.filter((part) => holding(part).end <= now),
		holding,
		event(name) {
			for (const [who, hold] of held) {
				if (!DECIDED[String(hold.reason)].ends.includes(name)) continue;
				if (name === "read") held.set(who, { ...hold, end: 0 });
				else held.delete(who);
			}
		},
		answer(now, asked, outcomes) {
			const whole = [];
			const tries = of("driver").tries + 1;
			for (const part of asked) {
				const { state, reason, retry, unasked } = outcomes[part];
				if (state !== "failed") held.set(part, { end: now + (part === "devices" ? MIN : 10 * MIN), reason: null, tries: 0 });
				else if (DECIDED[String(reason)].whose === "driver" && !unasked) whole.push({ end: now + lengthOf(reason, tries, retry), reason, tries });
				else held.set(part, { end: now + lengthOf(reason, of(part).tries + 1, retry), reason, tries: of(part).tries + 1 });
			}
			const longest = Math.max(...whole.map((hold) => hold.end));
			const last = whole.filter((hold) => hold.end === longest);
			if (last.length) held.set("driver", last.find(strong) ?? last[0]);
			else held.delete("driver");
		}
	};
}

const REAL = { after, due, ended, refused, told };

/** The faults, each a wrong way around the real functions. Every one of them was in the code once. */
const FAULTS = {
	"a registration is lost while the driver is held": { ended: (event, held) => (event === "registered" && held.source.wait ? held : ended(event, held)) },
	"the driver's wait is copied to every part": {
		after(given) {
			const plan = after(given);
			return plan.driver ? { ...plan, parts: Object.fromEntries(PARTS.map((part) => [part, plan.driver])) } : plan;
		}
	},
	"the page shows the driver's wait first": { told: (given) => told(given.source.wait && Date.parse(given.source.wait.until) > given.now ? { ...given, row: null } : given) },
	"Read now asks about the driver only": { refused: ({ source, now }) => refused({ source, rows: [], now }) }
};

/** What is wrong in one run, or null. */
function check(steps, fault = {}) {
	const run = { ...REAL, ...fault };
	const simple = model();
	let held = { source: { wait: null }, rows: PARTS.map((part) => ({ part, reason: null, wait: null })) };
	let now = T0;
	const happen = (name) => {
		held = run.ended(name, held);
		simple.event(name);
		if (name !== "read") return true;
		const left = simple.due(now).length ? null : simple.holding("networks").reason;
		return run.refused({ ...held, now }) === left;
	};
	for (const [i, step] of steps.entries()) {
		now += step.pass;
		if (step.event && !happen(step.event)) return `${i}: Read now said something else than it does`;
		const asked = run.due({ ...held, now });
		if (!isDeepStrictEqual(asked, simple.due(now))) return `${i}: other parts are due`;
		// What src/lib/run.mjs does with an event during a reading.
		const dropped = step.meanwhile === "registered" || step.meanwhile === "changed";
		if (asked.length && !dropped) {
			const outcomes = Object.fromEntries(asked.map((part) => [part, step.outcomes[part]]));
			const plan = run.after({ ...held, outcomes, kind: "lan", pauses: PAUSES, now });
			held = {
				source: { wait: plan.driver },
				rows: held.rows.map((row) => ({ ...row, reason: outcomes[row.part] ? outcomes[row.part].reason : row.reason, wait: plan.parts[row.part] ?? row.wait }))
			};
			simple.answer(now, asked, step.outcomes);
		}
		if (step.meanwhile && !happen(step.meanwhile)) return `${i}: Read now said something else than it does`;

		for (const row of held.rows) {
			const hold = simple.holding(row.part);
			const said = run.told({ source: held.source, row, now });
			const next = said.next === null ? Infinity : Date.parse(said.next);
			if (next !== Math.max(hold.end, now)) return `${i}: ${row.part} is told another time`;
			if (hold.end > now && hold.reason !== null && said.reason !== hold.reason) return `${i}: ${row.part} is told another reason`;
			// NO PART IS STUCK: at the time it is told it is due, and without a time it has a reason and a way out.
			if (next !== Infinity && !run.due({ ...held, now: next }).includes(row.part)) return `${i}: ${row.part} isn't due when told`;
			const out = EVENTS.filter((name) => run.due({ ...run.ended(name, held), now }).includes(row.part));
			if (next === Infinity && (said.reason === null || !out.length)) return `${i}: ${row.part} is stuck`;
			if (!out.includes("changed")) return `${i}: ${row.part} isn't read after the driver changed`;
		}
	}
	return null;
}

describe("the waits against a simple model", () => {
	const { random, draws, repeats } = drawing(SEED);
	const runs = Array.from({ length: RUNS }, () => makeRun(random));
	const different = new Set(runs.map((run) => JSON.stringify(run))).size;

	it("row 44: 500 random runs agree with the model, no part is ever stuck, and the four built-in faults are found", { timeout: 300_000 }, () => {
		console.log(`row 44: seed ${SEED}, ${different} different runs of ${RUNS}, ${draws()} draws`);
		expect(repeats()).toBe(0);
		expect(different).toBeGreaterThan(450);
		const wrong = runs.map((run, i) => [i, check(run)]).filter(([, found]) => found);
		expect(wrong.slice(0, 5)).toEqual([]);
		for (const [name, fault] of Object.entries(FAULTS)) {
			const found = runs.some((run) => check(run, fault));
			console.log(`row 44: fault "${name}" ${found ? "found" : "NOT found"}`);
			expect(found, name).toBe(true);
		}
	});
});
