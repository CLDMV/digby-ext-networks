/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/settle.mjs
 *	@Date: 2026-12-25T13:54:09-08:00 (1798235649)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T14:19:56-08:00 (1798237196)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/*
 * WHAT DOES AN ANSWER CHANGE IN WHAT WE HAVE, AND IS IT FROM THE SOURCE WE KNOW (CLDMV/digby#19). Only a complete
 * answer can make something count as gone, and only this file decides that, how long it has been missing, and whether
 * an answer is to be believed. Pure: it reads and writes nothing.
 */

import { isDeepStrictEqual } from "node:util";
import { UUID } from "@cldmv/rummage/uuid";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * The only place that compares two source ids.
 * @param {{ stored: { source: string|null }|null, id: string|null }} given
 * @returns {"first"|"same"|"other"|"unknown"}
 */
export function whose({ stored, id }) {
	if (id === null) return "unknown";
	if (!stored || stored.source === null) return "first";
	return stored.source === id ? "same" : "other";
}

/** Whether this part's next complete answer counts at once: a person took the source over and it hasn't had one since. */
export function trusted(source, run) {
	return Boolean(source?.since) && (!run?.complete || run.complete < source.since);
}

/** @returns {number} the whole days something has been missing across complete answers */
export function days(missing) {
	return Math.floor(missing.millis / DAY);
}

/** A device that is online is seen now, when the source gives no time. */
function seenNow(part, row, at) {
	return part === "devices" && row.online === true && row.seen === null ? { ...row, seen: at } : row;
}

/**
 * "Didn't say" never replaces something known. `claimed` are the addresses rows of this answer have, `last` the time of
 * the answer `known` came with. A device that has gone offline was last seen at the last answer that said online.
 */
function kept(known, said, claimed, last) {
	const row = { ...said };
	if (row.seen === null) row.seen = known.online === true && row.online === false ? last : (known.seen ?? null);
	for (const key of ["guest", "purpose"]) if (row[key] === null) row[key] = known[key] ?? null;
	if (row.addresses?.length === 0) row.addresses = (known.addresses ?? []).filter((item) => !claimed.has(item.value));
	return row;
}

/** Whether nothing anybody is told about has changed: `seen` of a device that stays online is not told. */
function quiet(before, after) {
	if (before.online !== true || after.online !== true) return isDeepStrictEqual(before, after);
	return isDeepStrictEqual({ ...before, seen: null }, { ...after, seen: null });
}

const sameNetwork = (a, b) => a.vlan === b.vlan && a.name === b.name && isDeepStrictEqual([...a.ranges].sort(), [...b.ranges].sort());

/** Networks that are back under a new id: exactly one missing and one new one that look alike. */
function renames(missing, added) {
	const pairs = new Map();
	for (const [id, row] of added) {
		const old = missing.filter((sighting) => sameNetwork(sighting.row, row));
		if (old.length === 1 && added.filter(([, other]) => sameNetwork(old[0].row, other)).length === 1) pairs.set(id, old[0]);
	}
	return pairs;
}

/**
 * @param {object} given
 * @param {string} given.name — the part's name
 * @param {object} given.part — one part out of `readReport`
 * @param {object[]} given.have — the stored sightings of this driver and part
 * @param {object|null} given.run — the driver's run row of this part
 * @param {number} given.now — milliseconds
 * @param {boolean} given.trust — believe a sudden shrink (see `trusted`)
 * @returns {{ add: object[], change: object[], run: object, ids: string[], renamed: Array<{ from: string, to: string }> }}
 *   the rows to write (a new one without `driver` and `part`), and the ids to announce
 */
export function settle({ name, part, have, run, now, trust }) {
	const at = new Date(now).toISOString();
	const before = { complete: null, shrunk: null, ...run };
	const result = { add: [], change: [], run: { ...before, tried: at, state: part.state, reason: part.reason }, ids: [], renamed: [] };
	if (part.state === "failed") return result;

	const known = new Map(have.map((sighting) => [sighting.external, sighting]));
	const reported = new Map(part.rows.map(({ id, ...row }) => [id, row]));
	const unsure = new Set(part.unsure);
	const absent = have.filter((sighting) => !reported.has(sighting.external) && !unsure.has(sighting.external));
	const complete = part.state === "complete";
	const moved = name === "networks" && complete ? renames(absent, [...reported].filter(([id]) => !known.has(id))) : new Map();
	const taken = new Set([...moved.values()].map((sighting) => sighting.id));
	const claimed = new Set(part.rows.flatMap((row) => (row.addresses ?? []).map((item) => item.value)));

	for (const [external, said] of reported) {
		const old = moved.get(external) ?? known.get(external);
		const row = seenNow(name, said, at);
		if (!old) {
			const id = UUID.TB().toString();
			result.add.push({ id, external, row, first: at, last: at, back: null, gone: null, missing: null });
			result.ids.push(id);
			continue;
		}
		const sighting = { ...old, external, row: kept(old.row, row, claimed, old.last), last: at, back: old.gone ? at : old.back, gone: null, missing: null };
		if (!isDeepStrictEqual(sighting, old)) result.change.push(sighting);
		if (old.gone || old.external !== external || !quiet(old.row, sighting.row)) result.ids.push(old.id);
		if (moved.has(external)) result.renamed.push({ from: old.external, to: external });
	}

	// THE SUDDEN SHRINK: more than half of at least five would go at once. Taken as partial until it has held an hour.
	const missing = absent.filter((sighting) => !taken.has(sighting.id));
	// Rows that came, or came back, with the shrink or since it began don't make it look smaller.
	const present = have.filter((sighting) => !sighting.gone && (sighting.back ?? sighting.first) < (before.shrunk ?? at));
	const going = present.filter((sighting) => missing.includes(sighting));
	const short = present.length >= 5 && going.length * 2 > present.length;
	let shrunk = short ? before.shrunk : null;
	// Set by a clock that was ahead: the hour starts now.
	if (shrunk > at) shrunk = at;
	let believed = complete;
	if (complete && short) {
		if (trust || (shrunk && now - Date.parse(shrunk) >= HOUR)) shrunk = null;
		else {
			shrunk ??= at;
			believed = false;
		}
	}
	result.run.shrunk = shrunk;
	if (!believed) {
		if (complete) result.run.state = "partial";
		return result;
	}

	result.run.complete = at;
	const since = before.complete ? Math.min(Math.max(now - Date.parse(before.complete), 0), HOUR) : 0;
	for (const old of missing) {
		const gap = old.missing ? { since: old.missing.since, millis: old.missing.millis + since } : { since: at, millis: 0 };
		const sighting = { ...old, gone: old.gone ?? at, missing: gap };
		if (!isDeepStrictEqual(sighting, old)) result.change.push(sighting);
		if (!old.missing || days(old.missing) !== days(gap)) result.ids.push(old.id);
	}
	return result;
}
