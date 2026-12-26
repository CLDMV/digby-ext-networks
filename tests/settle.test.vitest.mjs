/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/settle.test.vitest.mjs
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
 * @fileoverview What an answer changes in what is stored (CLDMV/digby#19): only a complete answer can make something
 * count as gone. Pure.
 */

import { describe, expect, it } from "vitest";
import { days } from "../src/lib/settle.mjs";
import { DAY, HOUR, MIN, T0, complete, device, failed, many, network, partial, world } from "./helpers/reports.mjs";

const ids = (prefix, from, to) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}-${from + i}`).sort();

describe("settle", () => {
	it("row 1: a failed part removes nothing, and its age grows", () => {
		const w = world();
		w.answer(complete(many(device, 3)), T0);
		const result = w.answer(failed(), T0 + HOUR);
		expect([result.add, result.change, result.ids]).toEqual([[], [], []]);
		expect(w.gone()).toEqual([]);
		expect(w.state.run).toMatchObject({ state: "failed", reason: "unreachable", tried: new Date(T0 + HOUR).toISOString(), complete: new Date(T0).toISOString() });
	});

	it("row 2: a partial part adds and updates and marks nothing gone", () => {
		const w = world();
		w.answer(complete(many(device, 3)), T0);
		w.answer(partial([device(1, { guest: true }), device(4)]), T0 + MIN);
		expect(w.gone()).toEqual([]);
		expect(w.state.have.map((sighting) => sighting.external).sort()).toEqual(ids("d", 1, 4));
		expect(w.of("d-1").row.guest).toBe(true);
		expect(w.state.run.complete).toBe(new Date(T0).toISOString());
	});

	it("row 3: 8 of 12 missing: nothing goes for an hour, then exactly those missing then; the same for networks", () => {
		for (const [name, make, prefix] of [["devices", device, "d"], ["networks", network, "n"]]) {
			const w = world(name);
			const all = many(make, 12);
			w.answer(complete(all), T0);
			w.answer(complete(all.slice(0, 4)), T0 + 10 * MIN);
			expect(w.gone()).toEqual([]);
			expect(w.state.run.state).toBe("partial");
			w.answer(complete(all.slice(0, 4)), T0 + 40 * MIN);
			expect(w.gone()).toEqual([]);
			w.answer(complete(all.slice(0, 5)), T0 + 71 * MIN);
			expect(w.gone()).toEqual(ids(prefix, 6, 12));
			expect(w.state.run.shrunk).toBe(null);
		}
		// New ids that come with the shrink don't make it look smaller, however often it is heard.
		const swapped = world();
		const fresh = many((n) => device(n + 20), 10);
		swapped.answer(complete(many(device, 10)), T0);
		swapped.answer(complete(fresh), T0 + MIN);
		for (const minute of [1, 2, 30]) swapped.answer(complete(fresh), T0 + minute * MIN);
		expect(swapped.gone()).toEqual([]);
		swapped.answer(complete(fresh), T0 + 62 * MIN);
		expect(swapped.gone()).toEqual(ids("d", 1, 10));
	});

	it("row 4: rows that are back in between start the hour anew", () => {
		const w = world();
		const all = many(device, 12);
		w.answer(complete(all), T0);
		w.answer(complete(all.slice(0, 4)), T0 + 10 * MIN);
		w.answer(complete(all), T0 + 40 * MIN);
		expect(w.state.run.shrunk).toBe(null);
		w.answer(complete(all.slice(0, 4)), T0 + 80 * MIN);
		expect(w.gone()).toEqual([]);
		expect(w.state.run.shrunk).toBe(new Date(T0 + 80 * MIN).toISOString());
	});

	it("row 55: a shrink noted by a clock that was ahead lasts an hour from now, not for years", () => {
		const w = world();
		w.answer(complete(many(device, 12)), T0);
		w.answer(complete(many(device, 4)), T0 + 400 * DAY);
		w.answer(complete(many(device, 4)), T0 + MIN);
		expect(w.gone()).toEqual([]);
		expect(w.state.run.shrunk).toBe(new Date(T0 + MIN).toISOString());
		w.answer(complete(many(device, 4)), T0 + 62 * MIN);
		expect(w.gone()).toEqual(ids("d", 5, 12));
	});

	it("row 56: devices that come back with the shrink, or since it began, don't make it look smaller", () => {
		const w = world();
		const all = many(device, 11);
		w.answer(complete(all), T0);
		w.answer(complete(all.slice(0, 6)), T0 + MIN);
		expect(w.gone()).toEqual(ids("d", 7, 11));
		// Six are there. Four of them are missing now, and the five that were gone are back.
		const now = [...all.slice(0, 2), ...all.slice(6)];
		for (const minute of [2, 2, 12]) {
			w.answer(complete(now), T0 + minute * MIN);
			expect(w.gone()).toEqual([]);
		}
		w.answer(complete(now), T0 + 63 * MIN);
		expect(w.gone()).toEqual(ids("d", 3, 6));
	});

	it("row 5: 3 of 4 missing, and exactly half of 10, go at once", () => {
		const few = world();
		few.answer(complete(many(device, 4)), T0);
		few.answer(complete([device(1)]), T0 + MIN);
		expect(few.gone()).toEqual(ids("d", 2, 4));
		const half = world();
		half.answer(complete(many(device, 10)), T0);
		half.answer(complete(many(device, 5)), T0 + MIN);
		expect(half.gone()).toEqual(ids("d", 6, 10));
	});

	it("row 6: missing time counts across complete answers, at most an hour for each gap", () => {
		const steady = world();
		steady.answer(complete(many(device, 3)), T0);
		for (let hour = 1; hour <= 7 * 24 + 1; hour++) steady.answer(complete(many(device, 2)), T0 + hour * HOUR);
		expect(days(steady.of("d-3").missing)).toBe(7);
		const silent = world();
		silent.answer(complete(many(device, 3)), T0);
		silent.answer(complete(many(device, 2)), T0 + HOUR);
		silent.answer(complete(many(device, 2)), T0 + 7 * DAY);
		expect(silent.of("d-3").missing.millis).toBe(HOUR);
		expect(days(silent.of("d-3").missing)).toBe(0);
	});

	it("row 7: a device that comes back is the same sighting", () => {
		const w = world();
		w.answer(complete(many(device, 3)), T0);
		const before = w.of("d-3");
		w.answer(complete(many(device, 2)), T0 + MIN);
		w.answer(complete(many(device, 3)), T0 + 2 * MIN);
		expect(w.of("d-3")).toMatchObject({ id: before.id, first: before.first, gone: null, missing: null });
		expect(w.state.have).toHaveLength(3);
	});

	it("row 30: a known guest stays one when the source doesn't say; false ends it", () => {
		const w = world();
		w.answer(complete([device(1, { guest: true })]), T0);
		w.answer(complete([device(1, { guest: null })]), T0 + MIN);
		expect(w.of("d-1").row.guest).toBe(true);
		w.answer(complete([device(1, { guest: false })]), T0 + 2 * MIN);
		expect(w.of("d-1").row.guest).toBe(false);
	});

	it("row 32: a network's purpose stays when the source doesn't say, also under a new id", () => {
		const w = world("networks");
		w.answer(complete([network(1)]), T0);
		for (let hour = 1; hour <= 24; hour++) w.answer(complete([network(1, { purpose: null })]), T0 + hour * HOUR);
		expect(w.of("n-1").row.purpose).toBe("home");
		const before = w.of("n-1").id;
		w.answer(complete([network(1, { id: "n-9", purpose: null })]), T0 + 25 * HOUR);
		expect(w.of("n-9")).toMatchObject({ id: before, gone: null });
		expect(w.of("n-9").row.purpose).toBe("home");
		w.answer(complete([network(1, { id: "n-9", purpose: "guest" })]), T0 + 26 * HOUR);
		expect(w.of("n-9").row.purpose).toBe("guest");
	});

	it("row 33: a device keeps its last address unless another one has it now", () => {
		const at = (value) => [{ value, network: "n-1", fixed: false }];
		const values = (w, id) => w.of(id).row.addresses.map((item) => item.value);
		const w = world();
		w.answer(complete([device(1), device(2, { addresses: [] })]), T0);
		w.answer(complete([device(1, { addresses: [] }), device(2, { addresses: [] })]), T0 + MIN);
		expect(values(w, "d-1")).toEqual(["10.0.10.21"]);
		expect(values(w, "d-2")).toEqual([]);
		w.answer(complete([device(1, { addresses: at("10.0.10.60") }), device(2, { addresses: [] })]), T0 + 2 * MIN);
		expect(values(w, "d-1")).toEqual(["10.0.10.60"]);
		for (const minute of [3, 4]) {
			w.answer(complete([device(1, { addresses: [] }), device(2, { addresses: at("10.0.10.60") })]), T0 + minute * MIN);
			expect(values(w, "d-1")).toEqual([]);
			expect(values(w, "d-2")).toEqual(["10.0.10.60"]);
		}
	});

	it("row 39: an answer without `seen` never loses a time; gone offline, it is the last answer that said online", () => {
		const w = world();
		w.answer(complete([device(1, { online: true, seen: null })]), T0);
		w.answer(complete([device(1, { online: true, seen: null })]), T0 + MIN);
		w.answer(complete([device(1, { online: false, seen: null })]), T0 + 2 * MIN);
		expect(w.of("d-1").row.seen).toBe(new Date(T0 + MIN).toISOString());
		w.answer(complete([device(1, { online: null, seen: null })]), T0 + 3 * MIN);
		expect(w.of("d-1").row.seen).toBe(new Date(T0 + MIN).toISOString());
		const told = world();
		told.answer(complete([device(2, { online: false, seen: "2026-11-30T00:00:00.000Z" })]), T0);
		told.answer(complete([device(2, { online: false, seen: null })]), T0 + MIN);
		expect(told.of("d-2").row.seen).toBe("2026-11-30T00:00:00.000Z");
	});

	it("row 34: only `seen` of an online device moving is stored and not announced", () => {
		const w = world();
		w.answer(complete([device(1, { online: true, seen: "2026-12-01T00:00:00.000Z" })]), T0);
		const moved = w.answer(complete([device(1, { online: true, seen: "2026-12-01T00:01:00.000Z" })]), T0 + MIN);
		expect(moved.change).toHaveLength(1);
		expect(moved.ids).toEqual([]);
		expect(w.of("d-1").row.seen).toBe("2026-12-01T00:01:00.000Z");
		const off = w.answer(complete([device(1, { online: false, seen: "2026-12-01T00:01:00.000Z" })]), T0 + 2 * MIN);
		expect(off.ids).toEqual([w.of("d-1").id]);
	});
});
