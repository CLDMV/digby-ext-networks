/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/runtime-imports.test.vitest.mjs
 *	@Date: 2026-12-25T23:12:20-08:00 (1798269140)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T23:12:20-08:00 (1798269140)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview slothlet lets only the files it has mounted import the runtime (CLDMV/digby#147). This reads the source
 * tree: every script outside `src/api`, `src/shared` and `src/view` gets what it needs from the api file that calls it.
 * Tests are left out here.
 */

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const MOUNTED = ["src/api", "src/shared", "src/view"];
/** Folders of the package root that hold no source of it. The same name further down is read. */
const SKIPPED = ["node_modules", "tmp", "tests", "coverage", ".git"];
/** The name of either runtime, or of a part of it, as a string: whatever takes it (import, re-export, require, a comment in between). */
const RUNTIME = /["'`]@cldmv\/(?:rummage|slothlet)\/runtime(?:\/[^"'`]*)?["'`]/;

/** Every script of the package that slothlet doesn't mount, from the package root. */
function unmounted(dir = "") {
	return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((item) => {
		const name = dir ? `${dir}/${item.name}` : item.name;
		if (item.isDirectory()) return SKIPPED.includes(name) || MOUNTED.includes(name) ? [] : unmounted(name);
		return /\.[cm]?[jt]sx?$/.test(item.name) ? [name] : [];
	});
}

describe("the runtime", () => {
	it("row 1: no file that slothlet doesn't mount imports it", () => {
		const files = unmounted();
		expect(files).toEqual(expect.arrayContaining(["rummage.manifest.mjs", "sql/schema.mjs", "src/lib/store.mjs"]));
		// The pattern finds each way of writing it, in a file that is mounted and so may.
		expect(RUNTIME.test(readFileSync(path.join(ROOT, "src/api/networks/networks.mjs"), "utf8"))).toBe(true);
		for (const form of ["export { self } from ", "import ", "await import(", "await import(/* later */ ", "require(", "createRequire(import.meta.url)("])
			for (const name of ["rummage/runtime", "slothlet/runtime", "slothlet/runtime/async", "slothlet/runtime/live"]) expect(RUNTIME.test(`${form}"@cldmv/${name}"`), `${form}${name}`).toBe(true);
		for (const name of ["rummage/runtimes", "rummage/storage"]) expect(RUNTIME.test(`import "@cldmv/${name}"`), name).toBe(false);
		expect(files.filter((file) => RUNTIME.test(readFileSync(path.join(ROOT, file), "utf8")))).toEqual([]);
	});
});
