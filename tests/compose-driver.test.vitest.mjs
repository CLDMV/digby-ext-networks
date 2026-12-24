/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/compose-driver.test.vitest.mjs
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

/**
 * @fileoverview How a driver registers and is called, on a composed host with made-up driver packages
 * (CLDMV/digby#19): `acme` and `gamma` are ordinary drivers, `beta` also declares the ids that are leaves of
 * `networks`, `outsider` is not placed below `networks.driver.`.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RUNTIME_IMPORT, composeTestHost } from "@cldmv/rummage/testing";
import { descriptor, writeStandin } from "./helpers/driver-standin.mjs";

const ADMIN = Object.freeze({ sub: "p_ada", email: "ada@example.com", deviceId: "d_ada", isAdmin: true, roles: [] });
const MEMBER = Object.freeze({ sub: "p_bob", email: "bob@example.com", deviceId: "d_bob", isAdmin: false, roles: [] });
const ACME_PACKAGE = "@cldmv/digby-ext-networks-driver-acme";

/** A plain extension's root leaf: it tries to register only when the test asks. */
const OUTSIDER = `import { self } from ${RUNTIME_IMPORT};

export function activate() {}

export function deactivate() {}

export function join(given) {
	return self.networks.driver.register(given);
}
`;

let t;
beforeAll(async () => {
	const packages = [
		writeStandin({ id: "acme" }),
		writeStandin({ id: "beta", provides: ["beta", "list", "register", "changed"], leaves: { own: 'export default function own() {\n\treturn "off";\n}\n' } }),
		writeStandin({ id: "gamma", keeps: true }),
		// `outsider` registers nothing at activate (it isn't allowed to): only its `join` leaf tries.
		writeStandin({ id: "outsider", name: "@cldmv/digby-ext-outsider", base: "outsider", leaves: { outsider: OUTSIDER } })
	];
	t = await composeTestHost({ ext: new URL("..", import.meta.url), packages, store: null, app: "digby" });
}, 300_000);
afterAll(() => t?.close());

const acme = () => t.api.networks.driver.acme;
const beta = () => t.api.networks.driver.beta;
// `list` isn't published, so no extension may call it, the harness's probe (`t.run`) included. `t.actions.act` calls a
// leaf the way the host does for the page: from outside every extension, as this person.
const listAs = (who) => t.actions.act("networks.driver.list", [], who);
const drivers = () => listAs(ADMIN);
const listed = async (id) => (await drivers()).filter((driver) => driver.id === id);
const caught = async (fn) => {
	try {
		await fn();
		return null;
	} catch (err) {
		return err;
	}
};

describe("registering a driver and calling it", () => {
	beforeEach(async () => {
		await acme().fixture("reset");
		await acme().join(descriptor("acme"));
	});

	it("row 1: the driver's capabilities leaf runs as the driver, and nothing in its answer runs as networks", async () => {
		await acme().fixture("probe");
		const [driver] = await listed("acme");
		expect(driver.capabilities.reads.networks).toEqual({ state: "limited", reason: null });
		expect(driver.capabilities.version).toBe("nobody");
		expect(driver).toMatchObject({ kind: "lan", title: "Acme", writes: true, reason: null });
		expect(Object.keys(driver)).toEqual(["id", "kind", "title", "writes", "capabilities", "reason"]);
	});

	it("row 2: networks may not call the driver's own leaf", async () => {
		const may = (leaf) => t.api.slothlet.permissions.global.checkAccess("networks.driver.list", `networks.driver.acme.${leaf}`);
		expect([may("capabilities"), may("own")]).toEqual([true, false]);
		const given = descriptor("acme");
		const err = await caught(() => acme().join({ ...given, leaves: { ...given.leaves, report: "networks.driver.acme.own" } }));
		expect(err?.code).toBe("PERMISSION_DENIED");
		expect(err.message).toContain("is not open to");
	});

	it("row 3: a package that doesn't provide the id can't register it", async () => {
		const err = await caught(() => beta().join({ ...descriptor("beta"), id: "acme", title: "Taken" }));
		expect(err?.code).toBe("PERMISSION_DENIED");
		expect(err.message).toContain('provides: { "networks.driver": ["acme"] }');
		expect((await listed("acme")).map((driver) => driver.title)).toEqual(["Acme"]);
	});

	it("row 4: a package that isn't placed below networks.driver can't call register", async () => {
		const err = await caught(() => t.api.outsider.join(descriptor("outsider", { base: "outsider" })));
		expect(err?.code).toBe("PERMISSION_DENIED");
		expect(err.message).not.toContain("self.networks.driver.register:");
		expect(await listed("outsider")).toEqual([]);
	});

	it("row 5: a path of another package's leaf is refused", async () => {
		const given = descriptor("acme");
		const err = await caught(() => acme().join({ ...given, title: "Changed", leaves: { ...given.leaves, report: "networks.driver.beta.report" } }));
		expect(err?.code).toBe("PERMISSION_DENIED");
		expect(err.message).toContain("is not a leaf of");
		expect((await listed("acme")).map((driver) => driver.title)).toEqual(["Acme"]);
	});

	it("row 6: a function, an unknown key, a missing report and apply without check are refused", async () => {
		const given = descriptor("acme");
		const refused = async (change) => {
			const err = await caught(() => acme().join({ ...given, ...change }));
			return `${err?.code}: ${err?.message}`;
		};
		const { capabilities, report, plan, apply } = given.leaves;
		expect(await refused({ leaves: { capabilities, report: () => ({}) } })).toContain("not the function");
		expect(await refused({ extra: 1 })).toContain("unknown key 'extra'");
		expect(await refused({ leaves: { ...given.leaves, extra: report } })).toContain("unknown key 'leaves.extra'");
		expect(await refused({ leaves: { capabilities } })).toContain("invalid-request: self.networks.driver.register: leaves.report is required");
		expect(await refused({ leaves: { capabilities, report, plan, apply } })).toContain("come together or not at all");
		expect(await refused({ kind: "cable" })).toContain("kind is one of");
		expect(await refused({ title: " " })).toContain("needs a title");
		expect(await refused({ id: "Acme" })).toContain("an id is lower-case letters");
	});

	it("row 6 (data): a getter or a Proxy in the descriptor is refused, and none of its code runs", async () => {
		const given = { ...descriptor("acme"), title: "Changed" };
		let ran = 0;
		const getter = (object, key, value) =>
			Object.defineProperty({ ...object }, key, {
				enumerable: true,
				get: () => {
					ran++;
					return value;
				}
			});
		const cases = [
			getter(given, "title", "Changed"),
			{ ...given, leaves: getter(given.leaves, "report", given.leaves.report) },
			new Proxy({ ...given }, {}),
			{ ...given, leaves: new Proxy({ ...given.leaves }, {}) },
			{ ...given, leaves: { ...given.leaves, report: { toString: () => String(++ran) } } },
			// A key named `__proto__` is a key like any other: unknown, so refused.
			{ ...given, ["__proto__"]: { extra: 1 } },
			{ ...given, leaves: { ...given.leaves, ["__proto__"]: { extra: 1 } } },
			Object.create(
				new Proxy(
					{},
					{
						getPrototypeOf: () => {
							ran++;
							return null;
						}
					}
				),
				Object.getOwnPropertyDescriptors(given)
			)
		];
		for (const [index, one] of cases.entries()) {
			const err = await caught(() => acme().join(one));
			expect({ index, code: err?.code }).toEqual({ index, code: "invalid-request" });
		}
		expect(ran).toBe(0);
		expect((await listed("acme")).map((driver) => driver.title)).toEqual(["Acme"]);
	});

	it("row 7: the caller comes from slothlet, not from the argument", async () => {
		const forged = await caught(() => beta().join({ ...descriptor("acme"), title: "Taken", owner: ACME_PACKAGE }));
		expect(forged?.code).toBe("PERMISSION_DENIED");
		const extra = await caught(() => acme().join({ ...descriptor("acme"), title: "Changed", owner: "@example/other" }));
		expect(extra?.code).toBe("invalid-request");
		expect(extra.field).toBe("owner");
		expect((await listed("acme")).map((driver) => driver.title)).toEqual(["Acme"]);
	});

	it("row 8: without plan, apply and check the driver is read-only", async () => {
		await acme().join(descriptor("acme", { writes: false }));
		const [driver] = await listed("acme");
		expect(driver.writes).toBe(false);
		expect(Object.values(driver.capabilities.writes)).toEqual(Array(12).fill({ state: "none", reason: null }));
	});

	it("row 11: a driver that throws is a driver-error, with nothing of its error", async () => {
		const lines = [];
		const spies = ["debug", "info", "log", "warn", "error"].map((level) => vi.spyOn(console, level).mockImplementation((...args) => void lines.push(args.map((arg) => String(arg?.stack ?? arg)).join(" "))));
		const outs = [];
		try {
			for (const code of [null, "action-deadline"]) {
				await acme().fixture("throws", { message: "refused for key abc123 at 10.0.10.1", code });
				outs.push(await drivers());
			}
		} finally {
			for (const spy of spies) spy.mockRestore();
		}
		for (const out of outs) {
			expect(out.find((driver) => driver.id === "acme")).toMatchObject({ capabilities: null, reason: "driver-error" });
			expect(out.find((driver) => driver.id === "beta").reason).toBeNull();
		}
		const said = `${JSON.stringify(outs)}\n${lines.join("\n")}`;
		expect(said).not.toContain("abc123");
		expect(said).not.toContain("10.0.10.1");
		expect(lines).toContain("[networks] driver acme: capabilities: driver-error");
	});

	it("row 12: registered again it is listed once, and an old off doesn't remove the new entry", async () => {
		const first = await acme().join(descriptor("acme"));
		const second = await acme().join(descriptor("acme"));
		expect((await listed("acme")).length).toBe(1);
		first();
		expect((await listed("acme")).map((driver) => driver.id)).toEqual(["acme"]);
		second();
		expect((await listed("acme")).map((driver) => driver.id)).toEqual([]);
	});

	it("row 14: each driver has its own capabilities", async () => {
		const out = await drivers();
		expect(out.map((driver) => driver.id)).toEqual(["acme", "beta", "gamma"]);
		expect(out.map((driver) => driver.capabilities.reads.networks.state)).toEqual(["limited", "off", "limited"]);
	});

	it("row 18: the list is for administrators", async () => {
		const nobody = await caught(() => listAs(null));
		expect(nobody?.code).toBe("PERMISSION_DENIED");
		const member = await caught(() => listAs(MEMBER));
		expect(member?.code).toBe("PERMISSION_DENIED");
		// Refused by the leaf's own check, not by the permission tree.
		expect([nobody.message, member.message].map((message) => message.startsWith("self.networks.driver.list:"))).toEqual([true, true]);
		expect((await drivers()).length).toBeGreaterThan(0);
	});

	it("row 24: an id that is a leaf of networks is refused", async () => {
		for (const id of ["list", "register", "changed"]) {
			const err = await caught(() => beta().join({ ...descriptor("beta"), id }));
			expect(err?.code).toBe("invalid-request");
			expect(err.field).toBe("id");
		}
	});

	// Last: it takes a package off the tree.
	it("row 13: a driver whose package is gone is driver-off, the others are listed", async () => {
		await t.api.slothlet.api.remove("networks.driver.gamma");
		const out = await drivers();
		expect(out.find((driver) => driver.id === "gamma")).toMatchObject({ capabilities: null, reason: "driver-off" });
		expect(out.find((driver) => driver.id === "acme").reason).toBeNull();
		expect(out.find((driver) => driver.id === "acme").capabilities).not.toBeNull();
	});
});
