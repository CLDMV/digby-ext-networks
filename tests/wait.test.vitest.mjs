/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/wait.test.vitest.mjs
 *	@Date: 2026-12-25T13:57:37-08:00 (1798235857)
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
 * @fileoverview When a driver is asked next, and what ends a wait (CLDMV/digby#19). Pure.
 */

import { describe, expect, it } from "vitest";
import { REASONS } from "../src/lib/contract.mjs";
import { EVENTS as REAL, after, due, ended, refused, told } from "../src/lib/wait.mjs";
import { DAY, HOUR, MIN, T0 } from "./helpers/reports.mjs";
import { DECIDED, EVENTS, PARTS, lengthOf } from "./helpers/waits.mjs";

const PAUSES = { lan: { devices: 60, other: 600 }, overlay: { devices: 300, other: 600 } };
const NEVER = "9999-12-31T00:00:00.000Z";
const at = (ms) => (ms === Infinity ? NEVER : new Date(T0 + ms).toISOString());
const failure = (reason, extra = {}) => ({ state: "failed", reason, retry: null, ...extra });
const answered = (given) => after({ source: null, rows: [], kind: "lan", pauses: PAUSES, now: T0, ...given });
const wait = (ms, reason, tries = 1) => ({ until: at(ms), reason, tries });

describe("wait", () => {
	it("row 13: a rate limit waits as long as told, else 5 minutes", () => {
		for (const [retry, ms] of [[{ after: 30 }, 30_000], [null, 5 * MIN]]) {
			const plan = answered({ outcomes: { devices: failure("rate-limited", { retry }) } });
			expect(plan).toEqual({ driver: wait(ms, "rate-limited"), parts: {} });
			const source = { wait: plan.driver };
			expect(due({ source, rows: [], now: T0 + ms - 1 })).toEqual([]);
			expect(due({ source, rows: [], now: T0 + ms })).toEqual(PARTS);
		}
	});

	it("row 40: a registration ends the driver's wait, and no part is left behind", () => {
		// Only the devices were due, and they answer that the driver isn't set up.
		const rows = PARTS.map((part) => ({ part, reason: null, wait: wait(part === "devices" ? -1 : -2, null, 0) }));
		const plan = answered({ rows, outcomes: { devices: failure("not-configured") } });
		expect(plan).toEqual({ driver: wait(Infinity, "not-configured"), parts: {} });
		const source = { wait: plan.driver };
		expect(due({ source, rows, now: T0 + HOUR })).toEqual([]);
		const free = ended("registered", { source, rows });
		expect(free.source.wait).toBe(null);
		expect(due({ ...free, now: T0 })).toEqual(PARTS);
	});

	it("row 41: the driver's wait and a part's own never change each other", () => {
		const rows = [{ part: "routes", reason: "right-missing", wait: wait(HOUR, "right-missing") }];
		const plan = answered({ rows, outcomes: { devices: failure("unreachable") } });
		expect(plan).toEqual({ driver: wait(MIN, "unreachable"), parts: {} });
		const source = { wait: plan.driver };
		expect(due({ source, rows, now: T0 + MIN })).toEqual(["networks", "devices", "dns"]);
		expect(ended("registered", { source, rows })).toEqual({ source, rows });
		// A part's own failure in the same answer counts its own failures, not the driver's.
		const both = answered({
			source: { wait: wait(-1, "unreachable", 3) },
			rows,
			outcomes: { devices: failure("unreachable"), routes: failure("unknown", { unasked: true }) }
		});
		expect([both.driver.tries, both.parts.routes.tries]).toEqual([4, 2]);
		// A part that answers ends the driver's wait.
		expect(answered({ source, rows, outcomes: { devices: { state: "complete", reason: null } } })).toEqual({ driver: null, parts: { devices: wait(MIN, null, 0) } });
	});

	it("row 42: every reason of the contract has its line, and waits and ends as it says", () => {
		expect(REAL).toEqual(EVENTS);
		const reasons = [...REASONS, "unknown", null];
		expect(Object.keys(DECIDED).sort()).toEqual(reasons.map(String).sort());
		for (const reason of reasons) {
			for (const unasked of [false, true]) {
				const { whose, ends } = DECIDED[String(reason)];
				const driver = whose === "driver" && !unasked;
				let held = { source: { wait: null }, rows: [{ part: "devices", reason: null, wait: null }] };
				for (let tries = 1; tries <= 5; tries++) {
					const plan = answered({ ...held, outcomes: { devices: failure(reason, { unasked }) } });
					const made = wait(lengthOf(reason, tries), reason, tries);
					expect(plan, `${reason}, ${tries}`).toEqual(driver ? { driver: made, parts: {} } : { driver: null, parts: { devices: made } });
					held = { source: { wait: plan.driver }, rows: [{ part: "devices", reason, wait: plan.parts.devices ?? null }] };
				}
				for (const event of EVENTS) {
					const left = ended(event, held);
					const now = driver ? left.source.wait : left.rows[0].wait;
					const before = driver ? held.source.wait : held.rows[0].wait;
					const expected = !ends.includes(event) ? before : event === "read" ? { ...before, until: null } : null;
					expect(now, `${reason}, ${event}`).toEqual(expected);
					expect(due({ ...left, now: T0 }).includes("devices"), `${reason}, ${event}`).toBe(ends.includes(event));
				}
			}
		}
		// The usual pause after an answer.
		const usual = [{ part: "devices", reason: null, wait: answered({ outcomes: { devices: { state: "partial", reason: "detail-failed" } } }).parts.devices }];
		expect(usual[0].wait).toEqual(wait(MIN, null, 0));
		for (const event of EVENTS) expect(due({ ...ended(event, { source: null, rows: usual }), now: T0 }).includes("devices"), event).toBe(DECIDED.null.ends.includes(event));
	});

	it("row 43: what a page and Read now are told is the wait that holds the part", () => {
		const row = { part: "networks", reason: "right-missing", wait: wait(HOUR, "right-missing") };
		const short = { wait: wait(MIN, "unreachable") };
		expect(told({ source: short, row, now: T0 })).toEqual({ reason: "right-missing", next: at(HOUR) });
		expect(told({ source: short, row: { ...row, wait: null }, now: T0 })).toEqual({ reason: "unreachable", next: at(MIN) });
		// Over: how the last try went, and it is asked now.
		expect(told({ source: short, row, now: T0 + HOUR })).toEqual({ reason: "right-missing", next: at(HOUR) });
		expect(told({ there: false, source: short, row, now: T0 })).toEqual({ reason: "driver-off", next: null });
		// Of two without an end, the one that "Read now" doesn't end, wherever it is and in either order.
		const [open, shut] = [wait(Infinity, "not-configured"), wait(Infinity, "certificate-changed")];
		for (const [a, b] of [[open, shut], [shut, open]]) expect(told({ source: { wait: a }, row: { ...row, wait: b }, now: T0 })).toEqual({ reason: "certificate-changed", next: null });
		const both = ["not-configured", "certificate-changed"];
		for (const [a, b] of [both, both.toReversed()]) expect(answered({ outcomes: { networks: failure(a), devices: failure(b) } }).driver.reason).toBe("certificate-changed");

		const all = PARTS.map((part) => ({ part, reason: "certificate-changed", wait: shut }));
		expect(refused({ source: null, rows: all, now: T0 })).toBe("certificate-changed");
		expect(refused({ source: { wait: shut }, rows: [], now: T0 })).toBe("certificate-changed");
		expect(refused({ source: null, rows: all.slice(1), now: T0 })).toBe(null);
	});

	it("row 54: a wait set by a clock that was ahead doesn't hold for years; a day's rate limit does hold", () => {
		const rows = [];
		const ahead = { wait: wait(400 * DAY, "unreachable") };
		expect(due({ source: ahead, rows, now: T0 })).toEqual(PARTS);
		expect(told({ source: ahead, row: null, now: T0 })).toEqual({ reason: null, next: at(0) });
		const day = { wait: answered({ outcomes: { devices: failure("rate-limited", { retry: { after: 86400 } }) } }).driver };
		expect(due({ source: day, rows, now: T0 })).toEqual([]);
		expect(due({ source: { wait: wait(Infinity, "certificate-changed") }, rows, now: T0 })).toEqual([]);
	});
});
