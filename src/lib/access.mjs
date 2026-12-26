/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/access.mjs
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
 * WHO MAY LOOK (CLDMV/digby#19). Administrators, for now; when rights per person come, this function changes.
 */

/**
 * @param {object} self — the caller's own `self`
 * @param {string} where — the surface, for the refusal
 * @param {{ packages?: string[] }} [opts] — the packages that may look too, for their own server work (no person)
 * @returns {Promise<object|null>} as `self.host.admin.require`
 */
export async function view(self, where, { packages = [] } = {}) {
	const who = self.host.principal();
	if (who?.kind === "extension" && packages.includes(who.module)) return null;
	return self.host.admin.require(where);
}

/** Whoever changes how a source is read: an administrator who may change the install. */
export function change(self, where) {
	return self.host.admin.write(where);
}
