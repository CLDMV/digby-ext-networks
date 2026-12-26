/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/compose-network-record.test.vitest.mjs
 *	@Date: 2026-12-25T14:01:47-08:00 (1798236107)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T14:01:47-08:00 (1798236107)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview The `network` record and what `device.list` says of devices and networks, on a composed host
 * (CLDMV/digby#19).
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { device, network } from "./helpers/reports.mjs";
import { MEMBER, clock, compose, devices, listed, records, round, script, write, writeAs, writeDriver, writeWriter } from "./helpers/composed.mjs";

let acmeDir;
let outsiderDir;
let t;
let acme;

beforeAll(() => {
	acmeDir = writeDriver("acme");
	outsiderDir = writeWriter("outsider", "@cldmv/digby-ext-outsider");
});
beforeEach(async () => {
	clock();
	acme = script("acme");
	t = await compose({ packages: [acmeDir, outsiderDir] });
}, 300_000);
afterEach(async () => {
	await t?.close();
	vi.useRealTimers();
});

const externals = () => records(t).map((record) => record.external.id).sort();
/** A network that looks like network 1 under another id. */
const twin = (id) => network(1, { id });

describe("the network record", () => {
	it("row 20: a network back under a new id keeps its record; with the old one there, or two alike, it is new", { timeout: 180_000 }, async () => {
		await round(t);
		const [first] = records(t);
		acme.rows.networks = [twin("n-7")];
		await round(t);
		expect(records(t).map(({ id }) => id)).toEqual([first.id]);
		expect(externals()).toEqual(["n-7"]);

		acme.rows.networks = [twin("n-7"), twin("n-8")];
		await round(t);
		expect(externals()).toEqual(["n-7", "n-8"]);

		acme.rows.networks = [twin("n-5")];
		await round(t);
		expect(externals()).toEqual(["n-5", "n-7", "n-8"]);
	});

	it("row 21: a person's note and range stay; the source's fields aren't a person's", { timeout: 120_000 }, async () => {
		await round(t);
		const [{ id }] = records(t);
		expect(await write(t, id, { note: "upstairs", range: { from: "::ffff:10.0.1.10", to: "10.0.1.99" } })).toBe(null);
		expect((await write(t, id, { external: { id: "n-2" } }))?.code).toBe("PERMISSION_DENIED");
		// Somebody without the right, and another package's own work.
		expect((await write(t, id, { note: "theirs" }, MEMBER))?.code).toBe("PERMISSION_DENIED");
		expect(await writeAs(t, "outsider", { recordType: "network", op: "update", id, fields: { note: "theirs" } })).toBe("PERMISSION_DENIED");
		expect(await write(t, id, { range: { from: "10.0.1.99", to: "10.0.1.10" } })).toEqual({ code: "invalid-field", field: "range" });
		acme.rows.networks = [network(1, { name: "Renamed" })];
		await round(t);
		expect(records(t)[0]).toMatchObject({ name: "Renamed", note: "upstairs", range: { from: "10.0.1.10", to: "10.0.1.99" }, external: { id: "n-1" } });
	});
});

describe("what device.list says", () => {
	it("row 24: exactly these fields, and no network field where the source named none", { timeout: 120_000 }, async () => {
		acme.rows.devices = [device(1), device(2, { addresses: [{ value: "10.0.10.22", network: "n-9", fixed: false }] }), device(3, { addresses: [{ value: "10.0.10.23", network: null, fixed: false }] })];
		await round(t);
		const answer = await devices(t);
		const first = answer.devices.find((item) => item.id === "d-1");
		expect(Object.keys(first).sort()).toEqual(["addresses", "driver", "first", "guest", "hints", "id", "mac", "missing", "name", "online", "place", "seen", "shared", "tags"]);
		expect(Object.keys(first.name).sort()).toEqual(["full", "given", "reported"]);
		expect(first).toMatchObject({ driver: "acme", place: "lan", missing: null, hints: { addresses: [] } });
		expect(first.addresses).toEqual([{ value: "10.0.10.21", network: records(t)[0].id }]);
		for (const id of ["d-2", "d-3"]) expect(Object.keys((await listed(t, id)).addresses[0])).toEqual(["value"]);
		expect(Object.keys(answer.networks)).toEqual(["known", "list"]);
		expect(answer.networks.known).toBe(true);
		expect(answer.networks.list.map((item) => Object.keys(item))).toEqual([["id", "purpose"]]);
	});

	it("row 31: each network with its purpose, null when unsaid, a missing one kept", { timeout: 120_000 }, async () => {
		expect((await devices(t)).networks).toEqual({ known: false, list: [] });
		acme.rows.networks = [network(1), network(2, { purpose: null }), network(3, { purpose: "guest" })];
		await round(t);
		const idOf = (external) => records(t).find((record) => record.external.id === external).id;
		const purposes = async () => Object.fromEntries((await devices(t)).networks.list.map((item) => [item.id, item.purpose]));
		const all = { [idOf("n-1")]: "home", [idOf("n-2")]: null, [idOf("n-3")]: "guest" };
		expect(await purposes()).toEqual(all);
		acme.rows.networks = [network(1), network(2, { purpose: null })];
		await round(t);
		expect(await purposes()).toEqual(all);
	});
});
