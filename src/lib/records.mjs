/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/records.mjs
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
 * WHICH `network` RECORD IS A REPORTED NETWORK, AND WHAT THE SOURCE WRITES IN IT (CLDMV/digby#19). `note` and `range`
 * are a person's and are never written here.
 */

import { UUID } from "@cldmv/rummage/uuid";

/** @returns {Promise<object[]>} every `network` record */
export function networkRecords(self) {
	return self.host.records.query("network");
}

/** @returns {object|null} the record of a driver's network */
export function recordOf(records, driver, external) {
	return records.find((record) => record.driver === driver && record.external?.id === external) ?? null;
}

/**
 * Bring the records in step with the networks a driver reported. A record is written only when something of it
 * changed, and never deleted.
 * @param {object} self — the caller's own `self`
 * @param {string} driver
 * @param {object[]} rows — the reported networks
 * @param {Array<{ from: string, to: string }>} renamed — networks that are back under a new id
 */
export async function writeNetworks(self, driver, rows, renamed) {
	if (!rows.length) return;
	const records = await networkRecords(self);
	for (const row of rows) {
		const record = recordOf(records, driver, renamed.find(({ to }) => to === row.id)?.from ?? row.id);
		const said = { external: { id: row.id }, name: row.name ?? "" };
		if (!record) await self.host.records.apply({ recordType: "network", op: "create", id: UUID.TB().toString(), fields: { driver, ...said } });
		else if (record.external.id !== row.id || record.name !== said.name) await self.host.records.apply({ recordType: "network", op: "update", id: record.id, ifRevision: record.rowVersion, fields: said });
	}
}
