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
 * else sets, ends or reads one. Pure.
 *
 * A WAIT is one value: `{ until, reason, tries }`. `until` is the time it lasts to (`NEVER` when only an event ends it,
 * null when it is over), `reason` why (null for the usual pause after an answer), `tries` the failures in a row. No
 * wait is null.
 *
 * There are two places for one, and neither ever changes the other: the DRIVER's, on its `source` row, and a PART's own,
 * on its `run` row. What holds a part is the longer of the two (`holding`). Whether it is due, what a page shows and what
 * "Read now" answers all come from that one wait, and what ends a wait depends only on the wait's own reason.
 */

import { PARTS } from "./contract.mjs";

const NEVER = "9999-12-31T00:00:00.000Z";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The pauses after the first, second, third and every later failure in a row. */
const BACKOFF = Object.freeze([1, 2, 5, 15].map((minutes) => minutes * MINUTE));

const backoff = ({ tries }) => BACKOFF[Math.min(tries, BACKOFF.length) - 1];
const hour = () => HOUR;
const never = () => Infinity;

/**
 * What can end a wait before its time: the driver registered (a restart is that too), "Read now" (taking a source over
 * is that too), and `driver.changed`.
 */
export const EVENTS = Object.freeze(["registered", "read", "changed"]);
const ASKED = Object.freeze(["read", "changed"]);

/** EVERY REASON: whether it holds the whole driver, how long, and which events end it. `none` is a wait without one. */
const RULES = Object.freeze({
	none: { whole: false, pause: hour, ends: ASKED },
	unreachable: { whole: true, pause: backoff, ends: ASKED },
	"driver-error": { whole: true, pause: backoff, ends: ASKED },
	unknown: { whole: true, pause: backoff, ends: ASKED },
	"refused-key": { whole: true, pause: hour, ends: ASKED },
	"rate-limited": { whole: true, pause: ({ retry }) => (retry ? retry.after * 1000 : 5 * MINUTE), ends: ASKED },
	"certificate-changed": { whole: true, pause: never, ends: ["changed"] },
	"not-configured": { whole: true, pause: never, ends: EVENTS },
	"driver-off": { whole: true, pause: never, ends: EVENTS },
	shape: { whole: false, pause: backoff, ends: ASKED },
	"right-missing": { whole: false, pause: hour, ends: ASKED },
	"detail-failed": { whole: false, pause: hour, ends: ASKED },
	"rows-dropped": { whole: false, pause: hour, ends: ASKED },
	"needs-login": { whole: false, pause: hour, ends: ASKED },
	"offline-needs-login": { whole: false, pause: hour, ends: ASKED },
	"switched-off": { whole: false, pause: hour, ends: ASKED },
	"version-too-old": { whole: false, pause: hour, ends: ASKED }
});

const rule = (reason) => RULES[reason ?? "none"] ?? RULES.unknown;
const rowOf = (rows, part) => rows.find((row) => row.part === part) ?? null;
/** The end of a wait in milliseconds. */
const end = (wait) => (!wait?.until ? 0 : wait.until === NEVER ? Infinity : Date.parse(wait.until));
const stamp = (time) => (time === Infinity ? NEVER : new Date(time).toISOString());

/** The longer of two waits; of two without an end, the one fewer events end. */
function longer(a, b) {
	if (!a || !b) return a ?? b ?? null;
	if (end(a) !== end(b)) return end(a) > end(b) ? a : b;
	return rule(b.reason).ends.length < rule(a.reason).ends.length ? b : a;
}

/** The wait that holds a part now, or null when it is due. */
function holding(source, row, now) {
	const wait = longer(source?.wait, row?.wait);
	return end(wait) > now ? wait : null;
}

/**
 * The parts to ask a driver for now.
 * @param {{ source: object|null, rows: object[], now: number }} held — the driver's source row and run rows
 * @returns {string[]}
 */
export function due({ source, rows, now }) {
	return PARTS.filter((part) => !holding(source, rowOf(rows, part), now));
}

/**
 * What a page says of a part: why it isn't being read, or how its last try went, and when it is asked again. `next` is
 * null only when no time ends the wait, and then there is a reason.
 * @param {{ there?: boolean, source: object|null, row: object|null, now: number }} given — `there`: the driver is registered
 * @returns {{ reason: string|null, next: string|null }}
 */
export function told({ there = true, source, row, now }) {
	if (!there) return { reason: "driver-off", next: null };
	const wait = holding(source, row, now);
	return { reason: wait?.reason ?? row?.reason ?? null, next: end(wait) === Infinity ? null : (wait?.until ?? stamp(now)) };
}

/**
 * What "Read now" answers, once it has ended what it can.
 * @param {{ source: object|null, rows: object[], now: number }} held
 * @returns {string|null} why nothing will be read, or null when something will
 */
export function refused({ source, rows, now }) {
	if (due({ source, rows, now }).length) return null;
	return told({ source, row: rowOf(rows, PARTS[0]), now }).reason;
}

/**
 * The stored waits as an event leaves them. "Read now" ends a wait but not the failures in a row: nothing got better.
 * @param {"registered"|"read"|"changed"} event
 * @param {{ source: object|null, rows: object[] }} held
 * @returns {{ source: object|null, rows: object[] }} a wait the event doesn't end is the same object
 */
export function ended(event, { source, rows }) {
	const left = (wait) => {
		if (!wait || !rule(wait.reason).ends.includes(event)) return wait;
		return event === "read" ? { ...wait, until: null } : null;
	};
	return { source: source && { ...source, wait: left(source.wait) }, rows: rows.map((row) => ({ ...row, wait: left(row.wait) })) };
}

/**
 * What a round's answer means for the waits.
 * @param {object} given
 * @param {object|null} given.source — the driver's source row as it was
 * @param {object[]} given.rows — the driver's run rows as they were
 * @param {Record<string, { state: string, reason: string|null, retry?: object|null, unasked?: boolean }>} given.outcomes —
 *   the parts that were due; `unasked` is one the driver can't be asked for, whose reason holds only itself
 * @param {"lan"|"overlay"} given.kind
 * @param {object} given.pauses — in seconds, by the driver's kind
 * @param {number} given.now
 * @returns {{ driver: object|null, parts: Record<string, object> }} the driver's wait as it is now (null: it answered, and
 *   nothing in the answer holds it), and the own wait of each part that gets one
 */
export function after({ source, rows, outcomes, kind, pauses, now }) {
	const parts = {};
	let driver = null;
	for (const [part, { state, reason, retry, unasked }] of Object.entries(outcomes)) {
		if (state !== "failed") {
			const usual = pauses[kind][part === "devices" ? "devices" : "other"] * 1000;
			parts[part] = { until: stamp(now + usual), reason: null, tries: 0 };
			continue;
		}
		const { whole, pause } = rule(reason);
		const everything = whole && !unasked;
		const tries = ((everything ? source : rowOf(rows, part))?.wait?.tries ?? 0) + 1;
		const wait = { until: stamp(now + pause({ tries, retry })), reason, tries };
		if (everything) driver = longer(driver, wait);
		else parts[part] = wait;
	}
	return { driver, parts };
}
