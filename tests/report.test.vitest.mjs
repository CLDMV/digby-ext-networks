/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/report.test.vitest.mjs
 *	@Date: 2026-12-24T00:07:15-08:00 (1798099635)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-24T00:07:15-08:00 (1798099635)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview The one reader of a driver's report (CLDMV/digby#19).
 */

import { describe, expect, it } from "vitest";
import { PARTS } from "../src/lib/contract.mjs";
import { readReport } from "../src/lib/report.mjs";

const BROKEN = { state: "failed", reason: "shape", retry: null, rows: [], dropped: 0, unsure: [] };
const part = (value, name = "routes") => readReport({ parts: { [name]: value } }, [name]).parts[name];
const route = (id) => ({ id, range: "10.0.20.0/24", device: "d-1", advertised: true, approved: false });
const complete = (rows) => ({ state: "complete", reason: null, retry: null, rows, dropped: 0, unsure: [] });

const SEED = 20261224;

/** mulberry32. */
function seeded(seed) {
	let s = seed >>> 0;
	return () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = s;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Random answers, broken ones included. `draws` keeps every number drawn. */
function generator(draws) {
	const next = seeded(SEED);
	const rng = () => {
		const n = next();
		draws.push(n);
		return n;
	};
	const chance = (p) => rng() < p;
	const pick = (items) => items[Math.floor(rng() * items.length)];
	const junk = () => pick([null, undefined, 0, -1, 1.5, "", "x", true, false, [], {}, [1, "a"], "10.0.10.1"]);
	const value = (good) => (chance(0.7) ? good() : junk());
	const text = () => value(() => pick(["a", "b", "10.0.10.0/24", "example.com"]));
	const bool = () => value(() => chance(0.5));
	const num = () => value(() => Math.floor(rng() * 5000));
	const texts = () => value(() => [text(), text()]);
	const object = (fields) => () =>
		value(() => {
			const out = {};
			for (const [key, make] of Object.entries(fields)) if (chance(0.6)) out[key] = make();
			if (chance(0.4)) out.extra = text();
			return out;
		});
	const fields = {
		name: () => (chance(0.5) ? text() : object({ given: text, reported: text, full: text })()),
		vlan: num,
		purpose: () => value(() => pick(["home", "guest", "other", "work"])),
		ranges: texts,
		gateway: text,
		dhcp: object({ enabled: bool, range: object({ from: text, to: text }), lease: num }),
		dns: object({ servers: texts, automatic: bool, domain: text }),
		mac: text,
		guest: bool,
		shared: bool,
		online: bool,
		seen: text,
		tags: texts,
		addresses: () => value(() => [object({ value: text, network: text, fixed: bool })(), object({ value: text })()]),
		hints: object({ addresses: texts }),
		range: text,
		device: text,
		advertised: bool,
		approved: bool,
		kind: () => value(() => pick(["forward", "split", "settings", "other"])),
		domain: text,
		to: () => (chance(0.5) ? text() : texts()),
		enabled: bool,
		upstream: object({ servers: texts }),
		override: bool,
		magic: bool,
		search: texts
	};
	const row = () =>
		value(() => {
			const out = object(fields)();
			const own = out !== null && typeof out === "object" && !Array.isArray(out) ? out : { extra: "x" };
			if (chance(0.9)) own.id = value(() => pick(["a", "b", "c", "d", "e"]));
			if (chance(0.7)) own.kind = pick(["forward", "split", "settings"]);
			return own;
		});
	const onePart = () =>
		value(() => ({
			state: value(() => pick(["complete", "partial", "failed", "complete", "partial", "other"])),
			reason: pick([undefined, null, "unreachable", "made up", "shape"]),
			retry: value(() => ({ after: num() })),
			rows: value(() => Array.from({ length: Math.floor(rng() * 5) }, row))
		}));
	const answer = () => {
		if (chance(0.03)) return junk();
		const parts = {};
		for (const name of [...PARTS, "bogus"]) if (chance(0.85)) parts[name] = onePart();
		return { source: value(() => ({ id: text() })), parts: value(() => parts) };
	};
	return { answer, asked: () => (chance(0.8) ? [...PARTS] : PARTS.filter(() => chance(0.5))) };
}

/** What reading a result again gives: the same, with nothing dropped this time. */
const again = (first) => ({ source: first.source, parts: Object.fromEntries(Object.entries(first.parts).map(([name, value]) => [name, { ...value, dropped: 0, unsure: [] }])) });

describe("readReport", () => {
	it("row 15 (rule 9): a part that is missing or has no usable form has failed with shape", () => {
		const out = readReport({ parts: { networks: { state: "done", rows: [] }, devices: { state: "complete" }, routes: { state: "partial", reason: "unreachable", rows: {} } } }, [...PARTS]);
		expect(out).toEqual({ source: { id: null }, parts: { networks: BROKEN, devices: BROKEN, routes: BROKEN, dns: BROKEN } });
		for (const answer of [null, "x", 7, []]) expect(readReport(answer, ["dns"])).toEqual({ source: { id: null }, parts: { dns: BROKEN } });
	});

	it("row 15 (rule 10): failed has no rows, partial and failed have a reason, complete has none", () => {
		expect(part({ state: "failed", reason: "unreachable", rows: [route("r-1")] })).toEqual({ ...BROKEN, reason: "unreachable" });
		expect(part({ state: "failed" })).toEqual({ ...BROKEN, reason: "unknown" });
		expect(part({ state: "partial", rows: [route("r-1")] })).toEqual({ ...complete([route("r-1")]), state: "partial", reason: "unknown" });
		expect(part({ state: "complete", reason: "unreachable", rows: [route("r-1")] })).toEqual(complete([route("r-1")]));
	});

	it("row 15 (rule 11): rows without an id are counted, fields are those of the table", () => {
		const bare = { id: "r-2", range: null, device: null, advertised: null, approved: null };
		const rows = [null, "r", { range: "10.0.20.0/24" }, { id: "" }, { id: 4 }, { id: "r-2", extra: "no", device: 7 }];
		expect(part({ state: "complete", rows })).toEqual({ ...complete([bare]), state: "partial", reason: "rows-dropped", dropped: 5 });
		expect(part({ state: "partial", reason: "detail-failed", rows })).toEqual({ ...complete([bare]), state: "partial", reason: "detail-failed", dropped: 5 });
		expect(part({ state: "complete", rows: [{ id: "d-1", addresses: [null, { value: "10.0.10.20", extra: 1 }] }] }, "devices").rows).toEqual([
			{ id: "d-1", mac: null, guest: null, name: null, shared: null, online: null, seen: null, tags: [], addresses: [{ value: "10.0.10.20", network: null, fixed: null }], hints: null }
		]);
	});

	it("row 15 (rule 12): source.id is text or null", () => {
		expect(readReport({ source: { id: "c-1" } }, []).source).toEqual({ id: "c-1" });
		for (const source of [undefined, null, "c-1", {}, { id: null }, { id: 5 }, { id: "" }, { id: ["c-1"] }]) expect(readReport({ source }, []).source).toEqual({ id: null });
	});

	it("row 15 (rule 13): retry.after is a whole number of seconds from 1 to 86400", () => {
		const retry = (after) => part({ state: "failed", reason: "rate-limited", retry: { after } }).retry;
		for (const after of [1, 30, 86400]) expect(retry(after)).toEqual({ after });
		for (const after of [0, -1, 1.5, 86401, "30", null]) expect(retry(after)).toBeNull();
	});

	it("row 16: a part nobody asked for doesn't come through", () => {
		const given = { state: "complete", rows: [] };
		const out = readReport({ parts: { networks: given, devices: given, bogus: given } }, ["devices", "bogus"]);
		expect(Object.keys(out.parts)).toEqual(["devices"]);
		expect(readReport({ parts: { networks: given } }, undefined).parts).toEqual({});
	});

	it("row 17: reading a result again gives the same, for 1000 random answers", () => {
		const draws = [];
		const random = generator(draws);
		const different = new Set();
		let kept = 0;
		for (let i = 0; i < 1000; i++) {
			const answer = random.answer();
			const asked = random.asked();
			different.add(JSON.stringify([answer, asked], (key, value) => (value === undefined ? "(undefined)" : value)));
			const first = readReport(answer, asked);
			for (const value of Object.values(first.parts)) kept += value.rows.length;
			expect({ i, out: readReport(first, asked) }).toEqual({ i, out: again(first) });
		}
		// The generator did not repeat within the draws used.
		const pairs = new Set();
		for (let i = 1; i < draws.length; i++) pairs.add(`${draws[i - 1]},${draws[i]}`);
		console.log(`row 17: seed ${SEED}, 1000 answers, ${different.size} different, ${kept} rows kept, ${draws.length} draws`);
		expect(pairs.size).toBe(draws.length - 1);
		// Short answers repeat by chance (897 of 1000 differ with this seed); far fewer would mean a stuck generator.
		expect(different.size).toBeGreaterThan(800);
		expect(kept).toBeGreaterThan(300);
	});

	it("row 23: each kind of dns row has its own fields", () => {
		const rows = [
			{ id: "f-1", kind: "forward", domain: "example.com", to: "10.0.10.53", enabled: true },
			{ id: "f-2", kind: "forward", domain: "example.net", to: "10.0.10.54", enabled: false },
			{ id: "example.org", kind: "split", domain: "example.org", to: ["10.0.10.53"] },
			{ id: "settings", kind: "settings", upstream: { servers: ["10.0.10.53"] }, override: false, magic: true, search: ["example.net"] }
		];
		expect(part({ state: "complete", rows }, "dns")).toEqual(complete(rows));
		expect(part({ state: "complete", rows: [rows[0], { ...rows[3], id: "s-1" }] }, "dns")).toEqual({ ...complete([rows[0]]), state: "partial", reason: "rows-dropped", dropped: 1 });
		expect(part({ state: "complete", rows: [rows[0], { id: "x", kind: "zone", domain: "example.com" }] }, "dns")).toEqual({ ...complete([rows[0]]), state: "partial", reason: "rows-dropped", dropped: 1 });
	});

	it("row 25: of two rows with one id the first counts; a row without an id makes the part partial", () => {
		const second = { ...route("r-1"), device: "d-2" };
		expect(part({ state: "complete", rows: [route("r-1"), second] })).toEqual({ ...complete([route("r-1")]), dropped: 1 });
		expect(part({ state: "complete", rows: [route("r-1"), { device: "d-2" }] })).toEqual({ ...complete([route("r-1")]), state: "partial", reason: "rows-dropped", dropped: 1 });
	});
});
