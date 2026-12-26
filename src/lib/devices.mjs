/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/devices.mjs
 *	@Date: 2026-12-25T13:55:07-08:00 (1798235707)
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
 * WHAT DO WE KNOW ABOUT EACH DEVICE (CLDMV/digby#19): the stored answers, as `machines` and the page take them. It
 * judges nothing.
 */

import { networkRecords, recordOf } from "./records.mjs";
import { days } from "./settle.mjs";
import { readRuns, readSightings, readSources } from "./store.mjs";

/**
 * @param {object} self — the caller's own `self`
 * @returns {Promise<{ devices: object[], networks: { known: boolean, list: Array<{ id: string, purpose: string|null }> } }>}
 */
export async function devices(self) {
	const [seen, nets, sources, runs, records] = await Promise.all([readSightings(self, { part: "devices" }), readSightings(self, { part: "networks" }), readSources(self), readRuns(self, { part: "networks" }), networkRecords(self)]);
	const recordId = (driver, external) => recordOf(records, driver, external)?.id;
	const place = new Map(sources.map((source) => [source.driver, source.kind]));
	const list = nets.flatMap(({ driver, external, row }) => {
		const id = recordId(driver, external);
		return id ? [{ id, purpose: row.purpose }] : [];
	});
	return {
		devices: seen.map(({ driver, external, row, first, missing }) => ({
			driver,
			id: external,
			mac: row.mac,
			place: place.get(driver),
			guest: row.guest,
			shared: row.shared,
			first,
			online: row.online,
			seen: row.seen,
			tags: row.tags,
			name: { given: row.name?.given ?? null, reported: row.name?.reported ?? null, full: row.name?.full ?? null },
			// An address whose network the source didn't name has no `network` field: it can't be told.
			addresses: row.addresses.map(({ value, network }) => {
				const id = network ? recordId(driver, network) : undefined;
				return id ? { value, network: id } : { value };
			}),
			hints: { addresses: row.hints?.addresses ?? [] },
			missing: missing ? { since: missing.since, days: days(missing) } : null
		})),
		networks: { known: runs.some((run) => run.complete), list }
	};
}
