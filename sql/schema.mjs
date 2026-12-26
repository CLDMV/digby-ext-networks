/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: sql/schema.mjs
 *	@Date: 2026-12-23T23:47:18-08:00 (1798098438)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T14:19:56-08:00 (1798237196)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * Drizzle table declarations for @cldmv/digby-ext-networks.
 *
 * Convention: prefix table names with this extension's short name + "__"
 * (e.g. "networks__rows") so tables don't collide with sibling
 * extensions in the shared per-profile DB.
 *
 * Workflow — this is the ONLY way to add a migration. Never hand-write a
 * migration.sql: drizzle-kit needs the snapshot.json it emits alongside to diff
 * the next change, and a hand-authored file skips it, breaking every generate
 * after. `npm run generate:check` fails CI if the two ever drift.
 *   1. Edit this file (add tables, columns, types).
 *   2. Run `npm run generate` (→ rummage generate) to produce
 *      sql/migrations/<ts>_<name>/ (migration.sql + snapshot.json).
 *   3. Commit BOTH the schema change AND the generated migration folder.
 *   4. Migrations auto-apply on next app boot — extensions never call
 *      a migration API themselves.
 *
 * What the drivers said, kept (CLDMV/digby#19). The words of a source are not records: a phone going to sleep is
 * not a change anybody made, so nothing here has a history. `src/lib/store.mjs` is the only reader and writer.
 */

import { table, text, uniqueIndex } from "@cldmv/rummage/storage";

/** The last known row of each thing a driver reported: per driver, part and the driver's own id. */
export const sightings = table(
	"networks__sighting",
	{
		id: text("id").primaryKey(),
		driver: text("driver").notNull(),
		part: text("part").notNull(),
		external: text("external").notNull(),
		row: text("row", { mode: "json" }).notNull(),
		first: text("first").notNull(),
		last: text("last").notNull(),
		// When it last came back after it had counted as gone.
		back: text("back"),
		gone: text("gone"),
		missing: text("missing", { mode: "json" })
	},
	(t) => [uniqueIndex("networks__sighting_key").on(t.driver, t.part, t.external)]
);

/** How the reading of one part of one driver stands, and when it is asked next. */
export const runs = table(
	"networks__run",
	{
		id: text("id").primaryKey(),
		driver: text("driver").notNull(),
		part: text("part").notNull(),
		tried: text("tried"),
		complete: text("complete"),
		state: text("state"),
		reason: text("reason"),
		// Its own wait: { until, reason, tries } (src/lib/wait.mjs). `reason` above is how its last try went.
		wait: text("wait", { mode: "json" }),
		shrunk: text("shrunk")
	},
	(t) => [uniqueIndex("networks__run_key").on(t.driver, t.part)]
);

/** Whom a driver's stored answers come from, and somebody else who answered. */
export const sources = table(
	"networks__source",
	{
		id: text("id").primaryKey(),
		driver: text("driver").notNull(),
		kind: text("kind").notNull(),
		source: text("source"),
		other: text("other"),
		since: text("since"),
		// The wait that holds the whole driver: { until, reason, tries } (src/lib/wait.mjs).
		wait: text("wait", { mode: "json" })
	},
	(t) => [uniqueIndex("networks__source_key").on(t.driver)]
);
