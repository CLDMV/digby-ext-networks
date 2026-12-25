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
 * @fileoverview When a driver is asked next (CLDMV/digby#19). Pure.
 */

import { describe, expect, it } from "vitest";
import { REASONS } from "../src/lib/contract.mjs";
import { after, due, ended, shown } from "../src/lib/wait.mjs";
import { HOUR, MIN, T0 } from "./helpers/reports.mjs";

const PAUSES = { lan: { devices: 60, other: 600 }, overlay: { devices: 300, other: 600 } };
const PARTS = ["networks", "devices", "routes", "dns"];
const NEVER = "9999-12-31T00:00:00.000Z";
const at = (ms) => new Date(T0 + ms).toISOString();
const failure = (reason, extra = {}) => ({ state: "failed", reason, retry: null, ...extra });
const answered = (given) => after({ source: null, rows: [], kind: "lan", pauses: PAUSES, now: T0, ...given });

/** Whose wait each reason is. A new reason in the contract has to be given one here. */
const WHOSE = {
	unreachable: "driver",
	"refused-key": "driver",
	"certificate-changed": "driver",
	"rate-limited": "driver",
	"right-missing": "part",
	shape: "part",
	"detail-failed": "part",
	"rows-dropped": "part",
	"needs-login": "part",
	"offline-needs-login": "part",
	"switched-off": "part",
	"version-too-old": "part",
	"not-configured": "driver",
	"driver-error": "driver",
	"driver-off": "driver",
	unknown: "driver"
};

describe("wait", () => {
	it("row 13: a rate limit waits as long as told, else 5 minutes", () => {
		for (const [retry, ms] of [[{ after: 30 }, 30_000], [null, 5 * MIN]]) {
			const plan = answered({ outcomes: { devices: failure("rate-limited", { retry }) } });
			expect(plan.driver.wait).toBe(at(ms));
			const source = plan.driver;
			expect(due({ source, rows: [], now: T0 + ms - 1 })).toEqual([]);
			expect(due({ source, rows: [], now: T0 + ms })).toEqual(PARTS);
		}
	});

	it("row 40: a registration ends the driver's wait, and no part is left behind", () => {
		// Only the devices were due, and they answer that the driver isn't set up.
		const rows = PARTS.map((part) => ({ part, state: "complete", reason: null, tries: 0, wait: at(part === "devices" ? -1 : -2) }));
		const plan = answered({ rows, outcomes: { devices: failure("not-configured") } });
		expect(plan).toEqual({ driver: { wait: NEVER, reason: "not-configured", tries: 1 }, parts: {} });
		expect(due({ source: plan.driver, rows, now: T0 + HOUR })).toEqual([]);
		expect(due({ source: plan.driver, rows, note: "registered", now: T0 })).toEqual(PARTS);
		expect(ended("registered", { source: plan.driver, rows }).source).toEqual({ wait: null, reason: null, tries: 0 });
	});

	it("row 41: the driver's wait and a part's own never change each other", () => {
		const rows = [{ part: "routes", state: "failed", reason: "right-missing", tries: 1, wait: at(HOUR) }];
		// Shorter than the part's: the part's stays.
		const plan = answered({ rows, outcomes: { devices: failure("unreachable") } });
		expect(plan).toEqual({ driver: { wait: at(MIN), reason: "unreachable", tries: 1 }, parts: {} });
		expect(due({ source: plan.driver, rows, now: T0 + MIN })).toEqual(["networks", "devices", "dns"]);
		expect(shown({ source: plan.driver, row: rows[0], now: T0 })).toEqual({ reason: "unreachable", next: at(HOUR) });
		// An event that doesn't end the driver's wait ends no part's either, unless it is that part's reason.
		const held = ended("registered", { source: plan.driver, rows });
		expect(held).toEqual({ source: plan.driver, rows });
		// A part's own failure in the same answer counts its own failures, not the driver's.
		const both = answered({
			source: { wait: null, reason: null, tries: 3 },
			rows,
			outcomes: { devices: failure("unreachable"), routes: failure("unknown", { unasked: true }) }
		});
		expect([both.driver.tries, both.parts.routes.tries]).toEqual([4, 2]);
		// A part that answers ends the driver's wait.
		const fine = answered({ source: plan.driver, rows, outcomes: { devices: { state: "complete", reason: null } } });
		expect(fine.driver).toEqual({ wait: null, reason: null, tries: 0 });
	});

	it("row 42: every reason of the contract is the driver's or a part's", () => {
		for (const reason of [...REASONS, "unknown"]) {
			const plan = answered({ outcomes: { devices: failure(reason) } });
			const whose = plan.driver.reason === reason ? "driver" : plan.parts.devices ? "part" : "nobody's";
			expect(whose, reason).toBe(WHOSE[reason]);
		}
	});
});
