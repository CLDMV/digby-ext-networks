/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/data.mjs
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

/*
 * IS WHAT A DRIVER HANDS OVER PLAIN DATA, AND ITS COPY (CLDMV/digby#19). The one reader of anything a driver gives
 * `networks`: its descriptor and its answers. A getter or a Proxy trap would run in the leaf that reads it, with the
 * permissions of `networks`, so the value is read through property descriptors and nothing of it is ever run.
 */

import { types } from "node:util";

const refused = (at, message) => new Error(message);

/** Plain: the prototype is some realm's `Object.prototype`, or none. */
function isPlain(value) {
	if (Array.isArray(value)) return true;
	const proto = Object.getPrototypeOf(value);
	// A Proxy as the prototype is refused unasked: asking for its prototype would run its trap.
	return proto === null || (!types.isProxy(proto) && Object.getPrototypeOf(proto) === null);
}

function copy(value, at, seen, options) {
	const { functions, refuse } = options;
	const name = at || "the value";
	if (types.isProxy(value)) throw refuse(at, `${name} is a Proxy — hand over plain data`);
	if (typeof value === "function") {
		if (functions) return value;
		throw refuse(at, `${name} is a function — hand over plain data`);
	}
	if (value === null || typeof value !== "object") return value;
	if (seen.has(value)) return seen.get(value);
	if (!isPlain(value)) throw refuse(at, `${name} is not a plain object — hand over plain data`);
	const out = Array.isArray(value) ? new Array(value.length) : {};
	seen.set(value, out);
	for (const [key, property] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
		if (!property.enumerable) continue;
		const field = at ? `${at}.${key}` : key;
		if (!("value" in property)) throw refuse(field, `${field} is a getter — hand over plain data`);
		// Defined, not assigned: a key named `__proto__` stays a key and doesn't become the copy's prototype.
		Object.defineProperty(out, key, { value: copy(property.value, field, seen, options), enumerable: true, writable: true, configurable: true });
	}
	return out;
}

/**
 * @param {unknown} value
 * @param {{ functions?: boolean, refuse?: (at: string, message: string) => Error }} [options] — `functions`: keep a
 *   function as it is (it is not called here); `refuse` builds the error
 * @returns {unknown} a copy that holds no code of the giver's
 * @throws {Error} for a getter, a Proxy, an object that isn't plain, or a function that isn't kept
 */
export function dataOf(value, { functions = false, refuse = refused } = {}) {
	return copy(value, "", new Map(), { functions, refuse });
}
