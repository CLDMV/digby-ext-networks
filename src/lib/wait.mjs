/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/wait.mjs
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
 * WHEN IS A DRIVER ASKED NEXT, AND FOR WHICH PARTS (CLDMV/digby#19). Every waiting time is decided here, and nothing
 * else reads or writes one. Pure.
 *
 * There are two kinds of wait, and neither ever changes the other:
 * - the DRIVER's: a reason that holds the whole driver, kept once on its `source` row;
 * - a PART's own: the usual pause, or a failure of that part alone, kept on its `run` row.
 * A part is asked when both are over. Each is `wait` (the time it isn't asked before, `NEVER` for one that only an event
 * ends, or null) with `tries` (failures in a row). The driver's `reason` says why it waits; a part's `reason` is that of
 * its last answer.
 */

import { PARTS } from "./contract.mjs";

const NEVER = "9999-12-31T00:00:00.000Z";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The pauses after the first, second, third and every later failure in a row. */
const BACKOFF = Object.freeze([1, 2, 5, 15].map((minutes) => minutes * MINUTE));

const backoff = ({ tries }) => BACKOFF[Math.min(tries, BACKOFF.length) - 1];
const never = () => Infinity;

/** The reasons that hold the whole driver, and how long each does. Every other reason is a part's own. */
const DRIVER = Object.freeze({
	unreachable: backoff,
	"driver-error": backoff,
	unknown: backoff,
	"refused-key": () => HOUR,
	"certificate-changed": never,
	"rate-limited": ({ retry }) => (retry ? retry.after * 1000 : 5 * MINUTE),
	"driver-off": never,
	"not-configured": never
});

const unconfigured = (reason) => reason === "driver-off" || reason === "not-configured";
const unaccepted = (reason) => reason === "certificate-changed";

/**
 * WHAT ENDS A WAIT. For each event: whether it ends the driver's wait and a part's own one, given the reason waited for,
 * and what the failures in a row are after. A restart is no event of its own: nothing about waiting is only in memory,
 * and the drivers register again.
 */
const ENDS = Object.freeze({
	// The driver answered, and nothing in the answer holds it.
	answered: { driver: () => true, part: () => false, tries: () => 0 },
	// The driver registered.
	registered: { driver: unconfigured, part: unconfigured, tries: () => 0 },
	// "Read now".
	read: { driver: (reason) => !unaccepted(reason), part: (reason) => !unaccepted(reason), tries: (tries) => tries },
	// `driver.changed`.
	changed: { driver: () => true, part: () => true, tries: () => 0 }
});

const rowOf = (rows, part) => rows.find((row) => row.part === part) ?? null;
/** A wait as a time in milliseconds. */
const until = (wait) => (!wait ? 0 : wait === NEVER ? Infinity : Date.parse(wait));
const stamp = (time) => (time === Infinity ? NEVER : new Date(time).toISOString());
const over = (held, now) => until(held?.wait) <= now;

/**
 * The stored waits as an event leaves them. What it doesn't change is handed back as the same object.
 * @param {"answered"|"registered"|"read"|"changed"} event
 * @param {{ source: object|null, rows: object[] }} held — the driver's source row and run rows
 * @returns {{ source: object|null, rows: object[] }}
 */
export function ended(event, { source, rows }) {
	const rule = ENDS[event];
	return {
		source: source && (source.wait || source.tries) && rule.driver(source.reason) ? { ...source, wait: null, reason: null, tries: rule.tries(source.tries) } : source,
		rows: rows.map((row) => (row.wait && rule.part(row.reason) ? { ...row, wait: null, tries: rule.tries(row.tries) } : row))
	};
}

/**
 * @param {object|null} source
 * @returns {string|null} the reason why "Read now" can't end the driver's wait, or null
 */
export function blocked(source) {
	return source?.wait === NEVER && unaccepted(source.reason) ? source.reason : null;
}

/**
 * The parts to ask a driver for now.
 * @param {{ source: object|null, rows: object[], note?: "registered"|"read"|"changed"|null, now: number }} given —
 *   `note` is an event this round has heard of
 * @returns {string[]}
 */
export function due({ source, rows, note = null, now }) {
	const held = note ? ended(note, { source, rows }) : { source, rows };
	return over(held.source, now) ? PARTS.filter((part) => over(rowOf(held.rows, part), now)) : [];
}

/**
 * @param {{ source: object|null, rows: object[] }} held
 * @returns {number} the earliest time a part is due, in milliseconds; `Infinity` when none will be by itself
 */
export function soonest({ source, rows }) {
	return Math.max(until(source?.wait), Math.min(...PARTS.map((part) => until(rowOf(rows, part)?.wait))));
}

/**
 * What a page says of a part's waiting: the driver's reason while the driver is held, else the part's last, and when it
 * is asked again, if that is a time.
 * @param {{ source: object|null, row: object, now: number }} given
 * @returns {{ reason: string|null, next: string|null }}
 */
export function shown({ source, row, now }) {
	const next = Math.max(until(source?.wait), until(row.wait));
	return { reason: over(source, now) ? row.reason : source.reason, next: next === 0 || next === Infinity ? null : stamp(next) };
}

/** The usual pause after an answer. `pauses` is in seconds, by the driver's kind. */
function usual(pauses, kind, part) {
	return pauses[kind][part === "devices" ? "devices" : "other"] * 1000;
}

/**
 * What a round's answer means for the waits: whose each is, how long, and why.
 * @param {object} given
 * @param {object|null} given.source — the driver's source row as it was
 * @param {object[]} given.rows — the driver's run rows as they were
 * @param {Record<string, { state: string, reason: string|null, retry?: object|null, unasked?: boolean }>} given.outcomes —
 *   the parts that were due; `unasked` is one the driver can't be asked for, whose reason holds only itself
 * @param {"lan"|"overlay"} given.kind
 * @param {object} given.pauses
 * @param {number} given.now
 * @returns {{ driver: { wait: string|null, reason: string|null, tries: number }, parts: Record<string, { wait: string, tries: number }> }}
 *   the driver's wait as it is now, and the own wait of each part that gets one
 */
export function after({ source, rows, outcomes, kind, pauses, now }) {
	const parts = {};
	let driver = null;
	for (const [part, { state, reason, retry, unasked }] of Object.entries(outcomes)) {
		if (state !== "failed") {
			parts[part] = { tries: 0, wait: stamp(now + usual(pauses, kind, part)) };
		} else if (!unasked && Object.hasOwn(DRIVER, reason)) {
			const tries = (source?.tries ?? 0) + 1;
			const wait = stamp(now + DRIVER[reason]({ tries, retry }));
			// Of several reasons in one answer the longest counts.
			if (!driver || until(wait) > until(driver.wait)) driver = { wait, reason, tries };
		} else {
			const tries = (rowOf(rows, part)?.tries ?? 0) + 1;
			const pause = Object.hasOwn(DRIVER, reason) ? DRIVER[reason] : reason === "shape" ? backoff : () => HOUR;
			parts[part] = { tries, wait: stamp(now + pause({ tries, retry })) };
		}
	}
	if (!driver) {
		const { wait, reason, tries } = ended("answered", { source: { wait: null, reason: null, tries: 0, ...source }, rows: [] }).source;
		driver = { wait, reason, tries };
	}
	return { driver, parts };
}
