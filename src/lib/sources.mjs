/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/sources.mjs
 *	@Date: 2026-12-25T13:55:07-08:00 (1798235707)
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
 * HOW OLD AND HOW GOOD IS EACH SOURCE (CLDMV/digby#19). From what is stored and what the last round heard: nothing here
 * calls a driver.
 */

import { PARTS, readable } from "./contract.mjs";
import { get, list } from "./drivers.mjs";
import { lastCapabilities, lastUnstored } from "./run.mjs";
import { readRuns, readSources } from "./store.mjs";
import { told } from "./wait.mjs";

/** No other source waiting, and every part the driver can be asked for answered at its last try. */
function fine(other, rows, can) {
	return !other && rows.some((row) => row.tried) && rows.every((row) => row.state !== "failed" || (can !== null && !readable(can.reads[row.part])));
}

/**
 * @param {object} self — the caller's own `self`
 * @returns {Promise<object[]>} by driver id; a driver that isn't there any more is still listed, with its age
 */
export async function sources(self) {
	const [stored, runs] = await Promise.all([readSources(self), readRuns(self)]);
	const ids = [...new Set([...list().map(({ id }) => id), ...stored.map(({ driver }) => driver)])].sort();
	return ids.map((id) => {
		const entry = get(id);
		const source = stored.find(({ driver }) => driver === id) ?? null;
		const rows = runs.filter(({ driver }) => driver === id);
		const can = lastCapabilities(id);
		const unstored = lastUnstored(id);
		const parts = PARTS.flatMap((part) => {
			const row = rows.find((run) => run.part === part);
			if (!row) return [];
			const { reason, next } = told({ there: Boolean(entry), source, row, unstored, now: Date.now() });
			return [[part, { state: row.state, reason, tried: row.tried, complete: row.complete, next }]];
		});
		return {
			id,
			title: entry?.title ?? id,
			kind: entry?.kind ?? source.kind,
			ok: !unstored && fine(source?.other, rows, can),
			other: source?.other ?? null,
			capabilities: can,
			parts: Object.fromEntries(parts)
		};
	});
}
