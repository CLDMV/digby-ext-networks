/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/helpers/reports.mjs
 *	@Date: 2026-12-25T13:57:37-08:00 (1798235857)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T13:57:37-08:00 (1798235857)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview Made-up rows and a model of the stored sightings for the pure suites (CLDMV/digby#19). Example names and
 * addresses only.
 */

import { settle } from "../../src/lib/settle.mjs";

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
export const T0 = Date.parse("2026-12-01T00:00:00.000Z");

const pair = (n) => n.toString(16).padStart(2, "0");

export const device = (n, over = {}) => ({
	id: `d-${n}`,
	mac: `00:00:5e:00:53:${pair(n)}`,
	guest: false,
	name: { given: null, reported: `device-${n}`, full: null },
	shared: false,
	online: false,
	seen: "2026-11-30T00:00:00.000Z",
	tags: [],
	addresses: [{ value: `10.0.10.${20 + n}`, network: "n-1", fixed: false }],
	hints: null,
	...over
});

export const network = (n, over = {}) => ({ id: `n-${n}`, name: `Net ${n}`, vlan: n, purpose: "home", ranges: [`10.0.${n}.0/24`], gateway: null, dhcp: null, dns: null, ...over });

export const many = (make, count) => Array.from({ length: count }, (_, i) => make(i + 1));

export const complete = (rows, extra = {}) => ({ state: "complete", reason: null, retry: null, rows, dropped: 0, unsure: [], ...extra });
export const partial = (rows) => complete(rows, { state: "partial", reason: "detail-failed" });
export const failed = (reason = "unreachable") => complete([], { state: "failed", reason });

/** The stored sightings and run of one part, kept the way `networks` writes what `settle` gives. */
export function world(name = "devices") {
	const state = { have: [], run: null };
	return {
		state,
		answer(part, now, trust = false) {
			const result = settle({ name, part, have: state.have, run: state.run, now, trust });
			state.have = [...state.have.map((sighting) => result.change.find((changed) => changed.id === sighting.id) ?? sighting), ...result.add];
			state.run = result.run;
			return result;
		},
		/** The driver's ids of what counts as gone, in order. */
		gone: () => state.have.filter((sighting) => sighting.gone).map((sighting) => sighting.external).sort(),
		of: (external) => state.have.find((sighting) => sighting.external === external) ?? null
	};
}
