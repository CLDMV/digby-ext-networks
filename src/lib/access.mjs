/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/access.mjs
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
 * WHO MAY LOOK (CLDMV/digby#19). Administrators, for now; when rights per person come, this function changes.
 */

import { self } from "@cldmv/rummage/runtime";

/**
 * @param {string} where — the surface, for the refusal
 * @returns {Promise<object|null>} as `self.host.admin.require`
 */
export function view(where) {
	return self.host.admin.require(where);
}
