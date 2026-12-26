/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/api/networks/driver/list.mjs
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
 * `self.networks.driver.list()` — the registered drivers and what each can do (CLDMV/digby#19). Not published: the
 * page calls it.
 */

import { self } from "@cldmv/rummage/runtime";
import { view } from "../../../lib/access.mjs";
import { capabilities } from "../../../lib/contract.mjs";
import { ask, list as registered } from "../../../lib/drivers.mjs";

/**
 * @returns {Promise<Array<{ id: string, kind: string, title: string, writes: boolean, capabilities: object|null, reason: string|null }>>}
 * @throws {Error} PERMISSION_DENIED without a person who may look
 */
export async function list() {
	await view(self, "self.networks.driver.list");
	return Promise.all(
		registered().map(async ({ id, kind, title, writes }) => {
			const result = await ask(self, id, "capabilities");
			const known = result.reason === undefined;
			return { id, kind, title, writes, capabilities: known ? capabilities(result.answer, { writes }) : null, reason: known ? null : result.reason };
		})
	);
}
