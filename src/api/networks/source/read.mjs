/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/api/networks/source/read.mjs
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
 * `self.networks.source.read({ driver })` — "Read now" (CLDMV/digby#19). It doesn't wait for the reading: that can take
 * longer than a page's action may. A changed certificate is not something reading again ends.
 */

import { self } from "@cldmv/rummage/runtime";
import { change } from "../../../lib/access.mjs";
import { get } from "../../../lib/drivers.mjs";
import { wish } from "../../../lib/run.mjs";
import { clearWaits, readRuns } from "../../../lib/store.mjs";
import { blocked } from "../../../lib/wait.mjs";

/**
 * @param {{ driver: string }} args
 * @returns {Promise<{ reason: string|null }>} why it won't be read, or null when it will
 * @throws {Error} PERMISSION_DENIED; invalid-request for a driver that isn't there
 */
export async function read(args) {
	await change("self.networks.source.read");
	const driver = args?.driver;
	if (!get(driver)) throw self.host.errors.answer("invalid-request", "self.networks.source.read: no such driver", { field: "driver" });
	const reason = blocked(await readRuns({ driver }));
	if (reason) return { reason };
	await clearWaits(driver);
	wish(driver, "now");
	return { reason: null };
}
