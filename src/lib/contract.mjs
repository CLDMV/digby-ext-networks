/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/contract.mjs
 *	@Date: 2026-12-24T00:07:15-08:00 (1798099635)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T13:55:07-08:00 (1798235707)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/*
 * THE WORDS OF THE DRIVER CONTRACT (CLDMV/digby#19): which words an answer may use, and what an answer says in them.
 * Pure: no `self`, so the conformance suite judges with the same functions `networks` does.
 */

export const KINDS = Object.freeze(["lan", "overlay"]);
export const PARTS = Object.freeze(["networks", "devices", "routes", "dns"]);
export const STATES = Object.freeze(["ready", "limited", "off", "none"]);
export const PARTSTATES = Object.freeze(["complete", "partial", "failed"]);
export const WRITES = Object.freeze([
	"network.dns.set",
	"address.fixed.set",
	"address.fixed.clear",
	"dns.forward.set",
	"dns.forward.remove",
	"dns.upstream.set",
	"dns.split.set",
	"dns.split.remove",
	"route.advertise",
	"route.approve",
	"policy.grant.set",
	"policy.grant.remove"
]);
export const REASONS = Object.freeze([
	"unreachable",
	"refused-key",
	"certificate-changed",
	"rate-limited",
	"right-missing",
	"shape",
	"detail-failed",
	"rows-dropped",
	"needs-login",
	"offline-needs-login",
	"switched-off",
	"version-too-old",
	"not-configured",
	"driver-error",
	"driver-off"
]);

/** What a driver says it can read: the parts, and whether `devices` rows can tell a fixed address. */
const READS = Object.freeze(["networks", "devices", "fixed", "routes", "dns"]);

/**
 * @param {unknown} value
 * @returns {boolean} whether it is an object with keys (not null, not a list)
 */
export function isRecord(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** @returns {boolean} whether a part with this capability is asked for */
export function readable(capability) {
	return capability.state === "ready" || capability.state === "limited";
}

/**
 * A driver's answer as data: a copy, so nothing the driver changes afterwards reaches it. `null` for one that can't be
 * copied (a function in it, a live class instance), which every reader takes as the wrong form.
 * @param {unknown} answer
 * @returns {unknown}
 */
export function data(answer) {
	try {
		return structuredClone(answer) ?? null;
	} catch {
		return null;
	}
}

/**
 * A reason code as anybody else sees it. A driver's own text never gets further than this.
 * @param {unknown} value
 * @returns {string|null} the code, "unknown" for anything that isn't in the list, null for no reason
 */
export function reason(value) {
	if (value === null || value === undefined) return null;
	return REASONS.includes(value) ? value : "unknown";
}

/**
 * What a `capabilities` answer says, always complete.
 * @param {unknown} answer
 * @param {{ writes?: boolean }} [opts] — `writes: false` for a driver without `plan`: every write is `none`
 * @returns {{ version: string|null, reads: object, writes: object }}
 */
export function capabilities(answer, { writes = true } = {}) {
	const given = isRecord(answer) ? answer : null;
	const table = (names, listed) =>
		Object.fromEntries(
			names.map((name) => {
				if (!given) return [name, { state: "none", reason: "shape" }];
				const entry = isRecord(listed) && Object.hasOwn(listed, name) && isRecord(listed[name]) ? listed[name] : null;
				return [name, { state: STATES.includes(entry?.state) ? entry.state : "none", reason: reason(entry?.reason) }];
			})
		);
	const version = given?.version;
	return {
		version: typeof version === "string" ? version : null,
		reads: table(READS, given?.reads),
		writes: table(WRITES, writes ? given?.writes : null)
	};
}
