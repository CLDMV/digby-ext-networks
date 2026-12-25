/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/api/networks/driver/changed.mjs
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
 * `self.networks.driver.changed({ id })` — a driver says that what it reads with has changed: its key, its address, its
 * accepted certificate (CLDMV/digby#19). A surface leaf, and only for the package that registered the id.
 */

import { self } from "@cldmv/rummage/runtime";
import { get } from "../../../lib/drivers.mjs";
import { forget, wish } from "../../../lib/run.mjs";
import { clearWaits } from "../../../lib/store.mjs";

/**
 * @param {{ id: string }} args
 * @throws {Error} PERMISSION_DENIED for an id the caller hasn't registered
 */
export async function changed(args) {
	const owner = self.slothlet.metadata.caller()?.baseModuleID ?? null;
	const id = args?.id;
	const entry = get(id);
	if (!owner || entry?.owner !== owner) throw self.host.errors.answer("PERMISSION_DENIED", "self.networks.driver.changed: a driver says this only about an id it has registered");
	forget(id);
	wish(id, "changed");
	await clearWaits(id);
}
