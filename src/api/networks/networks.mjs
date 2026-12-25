/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/api/networks/networks.mjs
 *	@Date: 2026-12-23T23:47:18-08:00 (1798098438)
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
 * @cldmv/digby-ext-networks — the NODE half's root leaf. The ext-host mounts this package's
 * src/api tree at ext.<app>.networks (filename-matches-folder flatten:
 * this file's exports land on the mount root). Sibling leaves reach each other
 * through slothlet's `self` — never by raw import (a raw import is a SECOND
 * module instance outside composition).
 *
 * Storage: this scaffold wires the storage tiers. If you don't need
 * persistence, delete sql/ and the setupSettings call below — the
 * extension still works without them.
 */

import { setupSettings } from "@cldmv/rummage/storage";
import { settings as _settingsSchema } from "../../../sql/settings.mjs";
import { self } from "@cldmv/rummage/runtime";
import { clear } from "../../lib/drivers.mjs";
import { begin, end } from "../../lib/run.mjs";
// Uncomment when you have tables to query:
// import { eq } from "@cldmv/rummage/storage";
// import { someTable } from "../../../sql/schema.mjs";

export const name = "networks";

export function activate(context) {
	// Wire this extension's settings declaration to its storage scope so the
	// sibling leaves at src/api/networks/settings/*.mjs can resolve what they
	// validate against + which scope to read/write. Must run before any
	// cross-extension call into our settings leaves.
	setupSettings({ settings: _settingsSchema, scope: context.storage, extId: context.extId });

	// A driver's job and the page's reads run later than this call, where `self` isn't bound: they hold these.
	begin({ every: self.host.scheduler.every, round: self.networks.source.round, setting: context.storage.settings.get });
	// What a device reads the live state through (the manifest's `state`).
	const devices = self.networks.device.list;
	const sources = self.networks.source.list;
	context.commands.register("networks.device.list", () => devices());
	context.commands.register("networks.source.list", () => sources());

	// Reading own settings (fast — the storage tier directly, no access check for self):
	// const theme = await context.storage.settings.get("theme");
	// Reading own custom tables:
	// const rows = await context.storage.db.select().from(someTable).all();

	// Register node-side commands here (the renderer reaches them via
	// context.ext.invoke("networks.<cmd>", …)). Track disposables on context.
	// context.commands.register("networks.hello", () => ({ ok: true }));
}

export function deactivate() {
	// Tear down anything not auto-disposed.
	end();
	clear();
}
