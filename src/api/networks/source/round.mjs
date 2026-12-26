/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/api/networks/source/round.mjs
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
 * `self.networks.source.round({ driver })` — what a driver's job runs (CLDMV/digby#19). A leaf so that the job, which
 * holds a reference to it, runs as a call of this extension. Not published.
 */

import { self } from "@cldmv/rummage/runtime";
import { round as look } from "../../../lib/run.mjs";

/** @param {{ driver: string }} args */
export function round({ driver }) {
	return look(self, driver);
}
