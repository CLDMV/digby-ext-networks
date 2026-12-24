/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/drivers.mjs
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
 * WHO IS REGISTERED, AND HOW IS ONE CALLED (CLDMV/digby#19). The registry keeps data only, `{ owner, leaves }`, never a
 * function. `ask` is the one place that calls a driver.
 */

import { self } from "@cldmv/rummage/runtime";

const _drivers = new Map();

/**
 * @param {{ id: string, kind: string, title: string, owner: string, leaves: object, writes: boolean }} entry
 * @returns {() => void} removes this entry, never a later one of the same id
 */
export function add(entry) {
	_drivers.set(entry.id, entry);
	return () => {
		if (_drivers.get(entry.id) === entry) _drivers.delete(entry.id);
	};
}

/** @returns {object[]} the entries, by id */
export function list() {
	return [..._drivers.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function clear() {
	_drivers.clear();
}

/** Nothing of what the driver threw goes further: not into the answer, not into the log. */
function failed(id, leaf, why = "driver-error") {
	console.warn(`[networks] driver ${id}: ${leaf}: ${why}`);
	return { reason: why };
}

/**
 * Call one of a driver's leaves, as the driver. Never throws for anything the driver does.
 * @param {string} id
 * @param {"capabilities"|"report"|"plan"|"apply"|"check"} leaf
 * @param {unknown} [args]
 * @returns {Promise<{ answer: unknown }|{ reason: "driver-off"|"driver-error"|"switched-off"|"shape" }>}
 */
export async function ask(id, leaf, args) {
	const entry = _drivers.get(id);
	if (!entry) return { reason: "driver-off" };
	if (!Object.hasOwn(entry.leaves, leaf)) return { reason: "switched-off" };
	const path = entry.leaves[leaf];
	try {
		self.host.callback.check(entry.owner, path);
	} catch (err) {
		if (err?.code === "not-found") return { reason: "driver-off" };
		return failed(id, leaf);
	}
	let answer;
	try {
		answer = await self.host.callback.call(entry.owner, path, args);
	} catch {
		return failed(id, leaf);
	}
	// A copy: what the driver changes afterwards doesn't reach it, and what can't be copied has the wrong form.
	try {
		return { answer: structuredClone(answer) };
	} catch {
		return failed(id, leaf, "shape");
	}
}
