/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/api/networks/source/list.mjs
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
 * `self.networks.source.list()` — each source, how old and how good it is (CLDMV/digby#19).
 */

import { self } from "@cldmv/rummage/runtime";
import { view } from "../../../lib/access.mjs";
import { sources } from "../../../lib/sources.mjs";

/** @returns {Promise<object[]>} as `sources()` (src/lib/sources.mjs) */
export async function list() {
	await view(self, "self.networks.source.list");
	return sources(self);
}
