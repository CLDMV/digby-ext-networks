/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/helpers/waits.mjs
 *	@Date: 2026-12-25T14:30:55-08:00 (1798237855)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T14:30:55-08:00 (1798237855)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview What was decided for every reason of the contract (CLDMV/digby#19), written down a second time and never
 * taken from `src/lib/wait.mjs`: whose wait it is, how long, and which events end it. A reason without a line here fails.
 */

import { HOUR, MIN } from "./reports.mjs";

export const PARTS = Object.freeze(["networks", "devices", "routes", "dns"]);
export const EVENTS = Object.freeze(["registered", "read", "changed"]);

const growing = [MIN, 2 * MIN, 5 * MIN, 15 * MIN, 15 * MIN];
const hourly = [HOUR, HOUR, HOUR, HOUR, HOUR];
const endless = [Infinity, Infinity, Infinity, Infinity, Infinity];
const line = (whose, lengths, ends) => ({ whose, lengths, ends });

/** `lengths`: after the first, second … fifth failure in a row. "null" is a failure without a reason, and the usual pause. */
export const DECIDED = Object.freeze({
	null: line("part", hourly, ["read", "changed"]),
	unreachable: line("driver", growing, ["read", "changed"]),
	"driver-error": line("driver", growing, ["read", "changed"]),
	unknown: line("driver", growing, ["read", "changed"]),
	"refused-key": line("driver", hourly, ["read", "changed"]),
	"rate-limited": line("driver", [5 * MIN, 5 * MIN, 5 * MIN, 5 * MIN, 5 * MIN], ["read", "changed"]),
	"certificate-changed": line("driver", endless, ["changed"]),
	"not-configured": line("driver", endless, ["registered", "read", "changed"]),
	"driver-off": line("driver", endless, ["registered", "read", "changed"]),
	shape: line("part", growing, ["read", "changed"]),
	"right-missing": line("part", hourly, ["read", "changed"]),
	"detail-failed": line("part", hourly, ["read", "changed"]),
	"rows-dropped": line("part", hourly, ["read", "changed"]),
	"needs-login": line("part", hourly, ["read", "changed"]),
	"offline-needs-login": line("part", hourly, ["read", "changed"]),
	"switched-off": line("part", hourly, ["read", "changed"]),
	"version-too-old": line("part", hourly, ["read", "changed"])
});

/** How long the `tries`-th failure in a row waits. */
export function lengthOf(reason, tries, retry = null) {
	if (reason === "rate-limited" && retry) return retry.after * 1000;
	return DECIDED[String(reason)].lengths[Math.min(tries, 5) - 1];
}

/** The simple model: who is held (the driver, or a part) until when, and nothing else. */
export function model() {
	const held = new Map(); // "driver" or a part → { end, reason, tries }
	const over = { end: 0, reason: null, tries: 0 };
	const of = (who) => held.get(who) ?? over;
	const strong = (hold) => hold.reason === "certificate-changed";
	/** The driver's, unless the part's lasts longer. */
	const holding = (part) => {
		const [a, b] = [of("driver"), of(part)];
		return b.end > a.end || (b.end === a.end && strong(b)) ? b : a;
	};
	return {
		due: (now) => PARTS.filter((part) => holding(part).end <= now),
		holding,
		/** Every wait there is, over or not. */
		waits: () => Object.fromEntries(held),
		event(name) {
			for (const [who, hold] of held) {
				if (!DECIDED[String(hold.reason)].ends.includes(name)) continue;
				if (name === "read") held.set(who, { ...hold, end: 0 });
				else held.delete(who);
			}
		},
		answer(now, asked, outcomes) {
			const whole = [];
			const tries = of("driver").tries + 1;
			for (const part of asked) {
				const { state, reason, retry, unasked } = outcomes[part];
				if (state !== "failed") held.set(part, { end: now + (part === "devices" ? MIN : 10 * MIN), reason: null, tries: 0 });
				else if (DECIDED[String(reason)].whose === "driver" && !unasked) whole.push({ end: now + lengthOf(reason, tries, retry), reason, tries });
				else held.set(part, { end: now + lengthOf(reason, of(part).tries + 1, retry), reason, tries: of(part).tries + 1 });
			}
			const longest = Math.max(...whole.map((hold) => hold.end));
			const last = whole.filter((hold) => hold.end === longest);
			if (last.length) held.set("driver", last.find(strong) ?? last[0]);
			else held.delete("driver");
		}
	};
}
