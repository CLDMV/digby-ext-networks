/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/wait.mjs
 *	@Date: 2026-12-25T13:54:09-08:00 (1798235649)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T13:54:09-08:00 (1798235649)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/*
 * WHEN IS A DRIVER ASKED NEXT, AND FOR WHICH PARTS (CLDMV/digby#19). Nothing else knows a waiting time. Pure.
 *
 * A `run` row is one part of one driver. Its `wait` is the time it isn't asked before, `NEVER` for one that only a
 * change of the driver ends, or null once somebody cleared it.
 */

import { PARTS } from "./contract.mjs";

const NEVER = "9999-12-31T00:00:00.000Z";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The pauses after the first, second, third and every later failure in a row. */
const BACKOFF = Object.freeze([1, 2, 5, 15].map((minutes) => minutes * MINUTE));

const backoff = ({ tries }) => BACKOFF[Math.min(tries, BACKOFF.length) - 1];
const never = () => Infinity;

/** The reasons that hold the whole driver, and how long each does. */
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

const backingOff = (reason) => DRIVER[reason] === backoff;
const rowOf = (rows, part) => rows.find((row) => row.part === part) ?? null;

/**
 * @param {object[]} rows — the driver's run rows
 * @returns {string|null} the reason why "Read now" can't end the wait, or null
 */
export function blocked(rows) {
	return rows.some((row) => row.reason === "certificate-changed" && row.wait === NEVER) ? "certificate-changed" : null;
}

/** Whether this wait is over: none, or its time has come. A registration also ends one that only the driver ends. */
function over(row, note, now) {
	if (!row?.wait) return true;
	if (row.wait !== NEVER) return Date.parse(row.wait) <= now;
	return note === "registered" && (row.reason === "driver-off" || row.reason === "not-configured");
}

/**
 * The parts to ask a driver for now. A changed driver ends every wait, and so does "Read now" unless the certificate
 * changed.
 * @param {{ rows: object[], note?: "registered"|"now"|"changed"|null, now: number }} given
 * @returns {string[]}
 */
export function due({ rows, note = null, now }) {
	if (note === "changed" || (note === "now" && blocked(rows) === null)) return [...PARTS];
	return PARTS.filter((part) => over(rowOf(rows, part), note, now));
}

/**
 * @param {object[]} rows — the driver's run rows
 * @returns {number} the earliest time a part is due, in milliseconds; `Infinity` when none will be by itself
 */
export function soonest(rows) {
	return Math.min(
		...PARTS.map((part) => {
			const wait = rowOf(rows, part)?.wait;
			if (!wait) return 0;
			return wait === NEVER ? Infinity : Date.parse(wait);
		})
	);
}

/** @returns {string|null} when this part is asked again, or null when that isn't a time */
export function upcoming(row) {
	return row.wait && row.wait !== NEVER ? row.wait : null;
}

/** The usual pause after an answer. `pauses` is in seconds, by the driver's kind. */
function usual(pauses, kind, part) {
	return pauses[kind][part === "devices" ? "devices" : "other"] * 1000;
}

/**
 * What a round's answer means for the waits.
 * @param {object} given
 * @param {object[]} given.rows — the driver's run rows as they were
 * @param {Record<string, { state: string, reason: string|null, retry?: object|null, unasked?: boolean }>} given.outcomes —
 *   the parts that were due; `unasked` is one the driver can't be asked for, which holds only itself
 * @param {"lan"|"overlay"} given.kind
 * @param {object} given.pauses
 * @param {number} given.now
 * @returns {Record<string, { tries: number, wait: string }>} per part whose row changes
 */
export function after({ rows, outcomes, kind, pauses, now }) {
	// Only the parts asked this round count the failures in a row: one the driver can't be asked for waits by itself.
	const asked = (row) => Object.hasOwn(outcomes, row.part) && !outcomes[row.part].unasked;
	const failures = rows.filter((row) => asked(row) && row.state === "failed" && backingOff(row.reason)).map((row) => row.tries);
	const driverTries = Math.max(0, ...failures) + 1;
	const plan = {};
	let longest = null;
	for (const [part, { state, reason, retry, unasked }] of Object.entries(outcomes)) {
		if (state !== "failed") {
			plan[part] = { tries: 0, until: now + usual(pauses, kind, part) };
			continue;
		}
		const whole = !unasked && Object.hasOwn(DRIVER, reason);
		const tries = whole && backingOff(reason) ? driverTries : (rowOf(rows, part)?.tries ?? 0) + 1;
		const pause = Object.hasOwn(DRIVER, reason) ? DRIVER[reason] : reason === "shape" ? backoff : () => HOUR;
		plan[part] = { tries, until: now + pause({ tries, retry }) };
		if (whole && (!longest || plan[part].until > longest.until)) longest = plan[part];
	}
	// A reason for the whole driver is written to every part, also those this round didn't ask for.
	if (longest) {
		for (const part of PARTS) {
			const own = plan[part];
			plan[part] = { tries: own?.tries ?? longest.tries, until: Math.max(own?.until ?? 0, longest.until) };
		}
	}
	return Object.fromEntries(Object.entries(plan).map(([part, { tries, until }]) => [part, { tries, wait: until === Infinity ? NEVER : new Date(until).toISOString() }]));
}
