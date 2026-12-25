/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/wait.test.vitest.mjs
 *	@Date: 2026-12-25T13:57:37-08:00 (1798235857)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T13:57:37-08:00 (1798235857)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview When a driver is asked next (CLDMV/digby#19). Pure.
 */

import { describe, expect, it } from "vitest";
import { after, due } from "../src/lib/wait.mjs";
import { MIN, T0 } from "./helpers/reports.mjs";

const PAUSES = { lan: { devices: 60, other: 600 }, overlay: { devices: 300, other: 600 } };
const PARTS = ["networks", "devices", "routes", "dns"];

describe("wait", () => {
	it("row 11: a part the driver can't be asked for doesn't lengthen the driver's backoff", () => {
		const rows = [{ part: "routes", state: "failed", reason: "unknown", tries: 9, wait: null }];
		const outcomes = { devices: { state: "failed", reason: "unreachable" }, routes: { state: "failed", reason: "unknown", unasked: true } };
		const waits = after({ rows, outcomes, kind: "lan", pauses: PAUSES, now: T0 });
		expect(waits.devices).toEqual({ tries: 1, wait: new Date(T0 + MIN).toISOString() });
	});

	it("row 11: a registration ends only the waits that wait for one", () => {
		const hour = new Date(T0 + 60 * MIN).toISOString();
		const never = "9999-12-31T00:00:00.000Z";
		const rows = PARTS.map((part) => ({ part, reason: part === "routes" ? "not-configured" : "refused-key", wait: part === "routes" ? never : hour }));
		expect(due({ rows, note: "registered", now: T0 })).toEqual(["routes"]);
		expect(due({ rows, now: T0 })).toEqual([]);
	});

	it("row 13: a rate limit waits as long as told, else 5 minutes", () => {
		for (const [retry, ms] of [[{ after: 30 }, 30_000], [null, 5 * MIN]]) {
			const waits = after({ rows: [], outcomes: { devices: { state: "failed", reason: "rate-limited", retry } }, kind: "lan", pauses: PAUSES, now: T0 });
			const rows = PARTS.map((part) => ({ part, ...waits[part] }));
			expect(rows.map((row) => row.wait)).toEqual(PARTS.map(() => new Date(T0 + ms).toISOString()));
			expect(due({ rows, now: T0 + ms - 1 })).toEqual([]);
			expect(due({ rows, now: T0 + ms })).toEqual(PARTS);
		}
	});
});
