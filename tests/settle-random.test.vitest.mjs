/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/settle-random.test.vitest.mjs
 *	@Date: 2026-12-25T13:57:52-08:00 (1798235872)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T13:57:52-08:00 (1798235872)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview Random runs of answers against a second, simple model that keeps every answer and works the result out
 * from the whole list (CLDMV/digby#19). Four faults built around `settle` have to be found by the same check.
 */

import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { days, settle, whose } from "../src/lib/settle.mjs";
import { HOUR, MIN, T0 } from "./helpers/reports.mjs";

const SEED = 20261225;
const RUNS = 500;
const ANSWERS = 60;
const ROWS = 40;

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

/** One run: the answers, decided before anything reads them. */
function makeRun(random) {
	const pick = (list) => list[Math.floor(random() * list.length)];
	const count = 1 + Math.floor(random() * ROWS);
	let now = T0;
	return Array.from({ length: 1 + Math.floor(random() * ANSWERS) }, () => {
		now += pick([MIN, 10 * MIN, 30 * MIN, 61 * MIN, 3 * HOUR]);
		const state = pick(["complete", "complete", "complete", "complete", "partial", "failed"]);
		const source = pick(["c-1", "c-1", "c-1", "c-1", "c-1", "c-1", "c-1", "c-2", null]);
		const keep = pick([1, 0.95, 0.9, 0.6, 0.2]);
		const rows = [];
		const unsure = [];
		for (let n = 1; n <= count && state !== "failed"; n++) {
			if (random() >= keep) continue;
			if (random() < 0.03) {
				unsure.push(`d-${n}`);
				continue;
			}
			const addresses = random() < 0.3 ? [] : [{ value: `10.0.10.${1 + Math.floor(random() * 2 * ROWS)}`, network: "n-1", fixed: false }];
			rows.push({ id: `d-${n}`, guest: pick([true, false, null]), online: pick([true, false]), seen: null, addresses });
		}
		return { now, source, part: { state, reason: state === "complete" ? null : "unreachable", retry: null, rows, dropped: unsure.length, unsure } };
	});
}

/** The simple model: the whole list so far, worked through from the start. */
function model(answers) {
	const known = new Map(); // id → { goneSince: boolean, millis: number }
	let source = null;
	let complete = null;
	let shrunk = null;
	for (const { now, source: from, part } of answers) {
		if (from !== null && source !== null && from !== source) continue;
		source ??= from;
		if (part.state === "failed") continue;
		// Rows that came since the shrink began are no part of it.
		const present = [...known].filter(([, item]) => !item.gone && item.first < (shrunk ?? now)).map(([id]) => id);
		const there = new Set([...part.rows.map((row) => row.id), ...part.unsure]);
		const going = present.filter((id) => !there.has(id));
		const short = present.length >= 5 && going.length * 2 > present.length;
		if (!short) shrunk = null;
		for (const { id } of part.rows) known.set(id, { gone: false, millis: 0, first: known.get(id)?.first ?? now });
		if (part.state !== "complete") continue;
		if (short) {
			if (shrunk === null || now - shrunk < HOUR) {
				shrunk ??= now;
				continue;
			}
			shrunk = null;
		}
		for (const [id, item] of known) {
			if (there.has(id)) continue;
			if (item.gone) item.millis += Math.min(now - complete, HOUR);
			else Object.assign(item, { gone: true, millis: 0 });
		}
		complete = now;
	}
	return [...known]
		.filter(([, item]) => item.gone)
		.map(([id, item]) => `${id}:${Math.floor(item.millis / (24 * HOUR))}`)
		.sort();
}

/** The faults, each a wrong way around the real functions. */
const FAULTS = {
	"count the days by the clock": {
		settle(given) {
			const result = settle(given);
			for (const sighting of result.change) if (sighting.missing) sighting.missing = { ...sighting.missing, millis: given.now - Date.parse(sighting.missing.since) };
			return result;
		}
	},
	"let a partial answer remove": { settle: (given) => settle(given.part.state === "partial" ? { ...given, part: { ...given.part, state: "complete" } } : given) },
	"forget shrunk": { settle: (given) => settle({ ...given, run: given.run && { ...given.run, shrunk: null } }) },
	"compare the source after storing": { whose: ({ id }) => whose({ stored: { source: id }, id }) }
};

/** What is wrong in one run, or null. */
function check(answers, fault = {}) {
	const judge = fault.whose ?? whose;
	const apply = fault.settle ?? settle;
	let have = [];
	let run = null;
	let source = null;
	const firsts = new Map();
	for (let i = 0; i < answers.length; i++) {
		const { now, source: from, part } = answers[i];
		const who = judge({ stored: { source }, id: from });
		const before = have;
		let result = { add: [], change: [], ids: [] };
		if (who !== "other") {
			source ??= from;
			result = apply({ name: "devices", part, have, run, now, trust: false });
			have = [...have.map((sighting) => result.change.find((changed) => changed.id === sighting.id) ?? sighting), ...result.add];
			run = result.run;
			const again = apply({ name: "devices", part, have, run, now, trust: false });
			if (again.add.length || again.change.length || again.ids.length) return `${i}: twice gives something new`;
		}
		const gone = have.filter((sighting) => sighting.gone).map((sighting) => `${sighting.external}:${days(sighting.missing)}`);
		if (!isDeepStrictEqual(gone.sort(), model(answers.slice(0, i + 1)))) return `${i}: gone or days differ`;
		if (new Set(have.map((sighting) => sighting.external)).size !== have.length) return `${i}: a sighting is there twice`;
		const claimed = new Set(part.rows.flatMap((row) => row.addresses.map((item) => item.value)));
		for (const sighting of have) {
			if (!firsts.has(sighting.external)) firsts.set(sighting.external, sighting.first);
			if (firsts.get(sighting.external) !== sighting.first) return `${i}: first changed`;
			const old = before.find((item) => item.id === sighting.id);
			if (!old) continue;
			const wentNow = sighting.gone && !old.gone;
			if (wentNow && (part.state !== "complete" || who === "other" || part.unsure.includes(sighting.external))) return `${i}: went without a complete answer`;
			if (old.row.guest !== null && sighting.row.guest === null) return `${i}: a known guest became unknown`;
			if (sighting.row.addresses.length === 0 && old.row.addresses.some((item) => !claimed.has(item.value))) return `${i}: a known address was lost`;
		}
	}
	return null;
}

describe("settle against a simple model", () => {
	const random = seeded(SEED);
	const first = [];
	let draws = 0;
	let repeats = 0;
	const counted = () => {
		const value = random();
		if (first.length < 4) first.push(value);
		else if (value === first[0]) repeats++;
		draws++;
		return value;
	};
	const runs = Array.from({ length: RUNS }, () => makeRun(counted));
	const different = new Set(runs.map((run) => JSON.stringify(run))).size;

	it("row 27: 500 random runs agree with the model, and the four built-in faults are found", { timeout: 300_000 }, () => {
		console.log(`row 27: seed ${SEED}, ${different} different runs of ${RUNS}, ${draws} draws`);
		expect(repeats).toBe(0);
		expect(different).toBeGreaterThan(450);
		const wrong = runs.map((run, i) => [i, check(run)]).filter(([, found]) => found);
		expect(wrong.slice(0, 5)).toEqual([]);
		for (const [name, fault] of Object.entries(FAULTS)) {
			const found = runs.some((run) => check(run, fault));
			console.log(`row 27: fault "${name}" ${found ? "found" : "NOT found"}`);
			expect(found, name).toBe(true);
		}
	});
});
