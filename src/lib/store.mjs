/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/store.mjs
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
 * The only file that reads or writes the three tables (CLDMV/digby#19). Inside an action its writes are the action's:
 * all of them or none.
 */

import { self } from "@cldmv/rummage/runtime";
import { and, eq } from "@cldmv/rummage/storage";
import { UUID } from "@cldmv/rummage/uuid";
import { runs, sightings, sources } from "../../sql/schema.mjs";

const db = () => self.host.storage.db();

/** The rows of a table whose columns equal what `where` gives. */
function select(table, where) {
	const terms = Object.entries(where)
		.filter(([, value]) => value !== undefined)
		.map(([column, value]) => eq(table[column], value));
	const query = db().select().from(table);
	return (terms.length ? query.where(and(...terms)) : query).all();
}

export const readSightings = (where = {}) => select(sightings, where);
export const readRuns = (where = {}) => select(runs, where);
export const readSources = (where = {}) => select(sources, where);

/** A driver's source row, or null. */
export async function readSource(driver) {
	return (await readSources({ driver }))[0] ?? null;
}

/** Write what `settle` gave for one driver and part. */
export async function writeSightings(driver, part, { add, change }) {
	for (const sighting of add) await db().insert(sightings).values({ ...sighting, driver, part }).run();
	for (const { id, ...values } of change) await db().update(sightings).set(values).where(eq(sightings.id, id)).run();
}

/** Write one run row, new or not. */
export async function writeRun(row) {
	const { id, ...values } = row;
	if (id) return db().update(runs).set(values).where(eq(runs.id, id)).run();
	return db().insert(runs).values({ ...values, id: UUID.TB().toString() }).run();
}

/** Write a source row, new or not, and answer it. */
export async function writeSource(row) {
	if (row.id) {
		const { id, ...values } = row;
		await db().update(sources).set(values).where(eq(sources.id, id)).run();
		return row;
	}
	const made = { ...row, id: UUID.TB().toString() };
	await db().insert(sources).values(made).run();
	return made;
}

/** End every wait of a driver. */
export async function clearWaits(driver) {
	await db().update(runs).set({ wait: null }).where(eq(runs.driver, driver)).run();
}
