/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/api/networks/device/list.mjs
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
 * `self.networks.device.list()` — every device the sources know (CLDMV/digby#19). For administrators, and for
 * `machines` in its own server work.
 */

import { self } from "@cldmv/rummage/runtime";
import { view } from "../../../lib/access.mjs";
import { devices } from "../../../lib/devices.mjs";

/** @returns {Promise<object>} as `devices()` (src/lib/devices.mjs) */
export async function list() {
	await view(self, "self.networks.device.list", { packages: ["@cldmv/digby-ext-machines"] });
	return devices(self);
}
