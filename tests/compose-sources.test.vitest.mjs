/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/compose-sources.test.vitest.mjs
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
 * @fileoverview Who may read what was stored, what is announced, and what stays when a driver is off or `networks`
 * starts again (CLDMV/digby#19), on a composed host.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "@cldmv/rummage/testing";
import { device } from "./helpers/reports.mjs";
import { ADMIN, MEMBER, announced, clock, compose, devices, enable, eventually, refused, round, script, seen, sightings, source, sources, writeDriver, writeReader } from "./helpers/composed.mjs";

let acmeDir;
let t;
let acme;

beforeAll(() => {
	acmeDir = writeDriver("acme");
});
beforeEach(() => {
	clock();
	acme = script("acme");
});
afterEach(async () => {
	await t?.close();
	t = null;
	vi.useRealTimers();
});

const start = async (options = {}) => (t = await compose({ packages: [acmeDir], ...options }));

describe("announcing", () => {
	it("row 19: ids of Digby's own only, and no sighting when nothing changed", { timeout: 120_000 }, async () => {
		await start();
		await round(t);
		await eventually(() => announced(t, "network-sighting").length > 0 && announced(t, "network-source").length > 0);
		const all = [...announced(t, "network-sighting"), ...announced(t, "network-source")];
		for (const private_ of ["00:00:5e", "10.0.", "acme"]) expect(JSON.stringify(all)).not.toContain(private_);
		// Digby's own ids, never the driver's.
		for (const id of all.flatMap((payload) => payload.ids ?? [])) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f-]{27}$/);
		const [changes, rounds] = [announced(t, "network-sighting").length, announced(t, "network-source").length];
		await round(t);
		await eventually(() => announced(t, "network-source").length > rounds);
		expect(announced(t, "network-sighting")).toHaveLength(changes);
	});
});

describe("what stays", () => {
	it("row 22: a driver that is switched off leaves its devices; on again they are the same ones", { timeout: 180_000 }, async () => {
		await start();
		await round(t);
		const ids = sightings(t, "devices").map(({ id }) => id);
		await enable(t, "acme", false);
		expect(t.scheduler.has("networks.read.acme")).toBe(false);
		expect((await devices(t)).devices).toHaveLength(3);
		expect((await source(t)).parts.devices.complete).toBeTruthy();
		await enable(t, "acme", true);
		expect(t.scheduler.has("networks.read.acme")).toBe(true);
		await round(t);
		expect(sightings(t, "devices").map(({ id }) => id)).toEqual(ids);
	});

	it("row 25: after a restart the list answers before any driver has registered", { timeout: 180_000 }, async () => {
		const dir = scratchDir("networks-early-");
		await start({ dir });
		await round(t);
		await t.close();
		await start({ dir, packages: [] });
		expect((await devices(t)).devices).toHaveLength(3);
		expect((await sources(t)).map(({ id, title, kind }) => ({ id, title, kind }))).toEqual([{ id: "acme", title: "acme", kind: "lan" }]);
	});
});

describe("who may call", () => {
	it("row 23: administrators, and machines for the devices only", { timeout: 180_000 }, async () => {
		await start({ packages: [acmeDir, writeReader("machines", "@cldmv/digby-ext-machines"), writeReader("outsider", "@cldmv/digby-ext-outsider")] });
		acme.rows.devices = [device(1)];
		await round(t);
		const may = (who, leaf) => t.api.slothlet.permissions.global.checkAccess(who, `networks.${leaf}`);
		expect([may("machines", "device.list"), may("machines", "source.list"), may("outsider", "device.list"), may("outsider", "source.list")]).toEqual([true, false, false, false]);
		expect(await refused(t.actions.act("networks.device.list", [], null))).not.toBe(null);
		expect(await refused(devices(t, MEMBER))).not.toBe(null);
		expect((await devices(t, ADMIN)).devices).toHaveLength(1);
		await t.scheduler.run("machines.look");
		await t.scheduler.run("outsider.look");
		expect(seen("machines").devices.value?.devices).toHaveLength(1);
		expect(seen("machines").sources.code).toBeTruthy();
		expect([seen("outsider").devices.code, seen("outsider").sources.code]).toEqual(["PERMISSION_DENIED", "PERMISSION_DENIED"]);
	});

	it("row 26: a driver can't say that another one changed", { timeout: 120_000 }, async () => {
		await start();
		expect(await refused(t.api.networks.driver.acme.changed("beta"))).toBe("PERMISSION_DENIED");
		expect(await refused(t.api.networks.driver.acme.changed("acme"))).toBe(null);
	});
});
