/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/api/networks/source/accept.mjs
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
 * `self.networks.source.accept({ driver, other })` — a person takes over the source that answered in place of the known
 * one (CLDMV/digby#19). Only the one the page showed.
 */

import { self } from "@cldmv/rummage/runtime";
import { change } from "../../../lib/access.mjs";
import { wish } from "../../../lib/run.mjs";
import { clearWaits, readRuns, readSource, writeSource } from "../../../lib/store.mjs";
import { blocked } from "../../../lib/wait.mjs";

/**
 * @param {{ driver: string, other: string }} args
 * @throws {Error} PERMISSION_DENIED; invalid-field when `other` isn't the one waiting
 */
export async function accept(args) {
	await change("self.networks.source.accept");
	const { driver, other } = args ?? {};
	const source = typeof driver === "string" ? await readSource(driver) : null;
	if (!source?.other || source.other !== other) throw self.host.errors.answer("invalid-field", "self.networks.source.accept: that source isn't the one waiting any more", { field: "other" });
	await writeSource({ ...source, source: other, other: null, since: new Date().toISOString() });
	if (!blocked(await readRuns({ driver }))) await clearWaits(driver);
	wish(driver, "now");
}
