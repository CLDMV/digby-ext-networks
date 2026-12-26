/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/drivers.mjs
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
 * WHO IS REGISTERED, AND HOW IS ONE CALLED (CLDMV/digby#19). The registry keeps data only, `{ owner, leaves }`, never a
 * function. `ask` is the one place that calls a driver.
 */

import { data } from "./contract.mjs";

const _drivers = new Map();
const _watchers = new Set();

function tell(id, there) {
	for (const watcher of _watchers) watcher(id, there);
}

/** Hear every registration (`there` true) and removal. */
export function watch(watcher) {
	_watchers.add(watcher);
}

/** @returns {object|null} the entry of this id */
export function get(id) {
	return _drivers.get(id) ?? null;
}

/** How long a driver may take, in milliseconds. A page waits for `capabilities`, and rummage ends a page's action after 15 seconds. */
const LIMITS = Object.freeze({ capabilities: 5_000, report: 120_000, plan: 60_000, apply: 60_000, check: 60_000 });

/**
 * @param {{ id: string, kind: string, title: string, owner: string, leaves: object, writes: boolean }} entry
 * @returns {() => void} removes this entry, never a later one of the same id
 */
export function add(entry) {
	_drivers.set(entry.id, entry);
	tell(entry.id, true);
	return () => {
		if (_drivers.get(entry.id) !== entry) return;
		_drivers.delete(entry.id);
		tell(entry.id, false);
	};
}

/** @returns {object[]} the entries, by id */
export function list() {
	return [..._drivers.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function clear() {
	_drivers.clear();
	_watchers.clear();
}

function note(id, leaf, why) {
	console.warn(`[networks] driver ${id}: ${leaf}: ${why}`);
}

/** Nothing of what the driver threw goes further: not into the answer, not into the log. */
function failed(id, leaf) {
	note(id, leaf, "driver-error");
	return { reason: "driver-error" };
}

/** What `call` answers, or a throw after `limit`. An answer that comes later is thrown away. */
async function within(limit, call) {
	let timer;
	const late = new Promise((_, reject) => {
		timer = setTimeout(() => reject(new Error("no answer in time")), limit);
		timer.unref?.();
	});
	try {
		return await Promise.race([call, late]);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Call one of a driver's leaves, as the driver. Never throws for anything the driver does, and always ends: no answer
 * within the leaf's limit is `driver-error`. The driver may still be working then, so after `apply` a `driver-error`
 * doesn't say whether the change arrived.
 * @param {object} self — the caller's own `self`
 * @param {string} id
 * @param {"capabilities"|"report"|"plan"|"apply"|"check"} leaf
 * @param {unknown} [args]
 * @returns {Promise<{ answer: unknown }|{ reason: "driver-off"|"driver-error"|"switched-off" }>} — `answer` is null when it wasn't data
 */
export async function ask(self, id, leaf, args) {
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
		answer = data(await within(LIMITS[leaf], self.host.callback.call(entry.owner, path, args)));
	} catch {
		return failed(id, leaf);
	}
	if (answer === null) note(id, leaf, "shape");
	return { answer };
}
