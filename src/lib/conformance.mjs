/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/conformance.mjs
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

/*
 * WHAT EVERY NETWORK DRIVER HAS TO PASS (CLDMV/digby#19). A test fixture (manifest `testing`), never a leaf. It judges
 * with `readReport`, `reason` and `capabilities`, not with rules of its own. See docs/networks.md, "Writing a driver".
 *
 * `makeDriver()` answers a fresh `{ ask(leaf, args), sent(), asked(), secrets, fail(how, opts) }`. Options: `plan`, the
 * argument of one `plan` call. A case the driver can't do is skipped and says so.
 */

import { defineConformance } from "@cldmv/rummage/conformance";
import { PARTS, REASONS, capabilities, data, isRecord, reason } from "./contract.mjs";
import { readReport } from "./report.mjs";

const FAILURES = Object.freeze(["unreachable", "refused-key", "shape"]);

const cannot = (ctx) => ctx.skip();

const report = (driver, parts = PARTS) => driver.ask("report", { parts: [...parts] });

/** The paths of `raw` that did not come through reading it: unknown fields and values of the wrong form. */
function lost(raw, read, at = "report") {
	if (Array.isArray(raw)) return Array.isArray(read) && read.length === raw.length ? raw.flatMap((value, i) => lost(value, read[i], `${at}[${i}]`)) : [at];
	if (!isRecord(raw)) return Object.is(raw, read) ? [] : [at];
	if (!isRecord(read)) return [at];
	return Object.keys(raw)
		.filter((key) => raw[key] !== undefined)
		.flatMap((key) => (Object.hasOwn(read, key) ? lost(raw[key], read[key], `${at}.${key}`) : [`${at}.${key}`]));
}

/** Everything a driver says to every reading leaf, thrown errors included. */
async function saidBy(driver, plan) {
	const said = [];
	const take = async (leaf, args) => {
		try {
			said.push(await driver.ask(leaf, args));
		} catch (err) {
			said.push(err);
		}
	};
	await take("capabilities");
	await take("report", { parts: [...PARTS] });
	if (plan !== undefined) await take("plan", plan);
	return said;
}

/** Every text in a value, keys and an error's own properties included. */
function textOf(value, seen = new Set()) {
	if (typeof value === "string") return value;
	if (value === null || typeof value !== "object" || seen.has(value)) return "";
	seen.add(value);
	return Object.getOwnPropertyNames(value)
		.map((key) => `${key}\n${textOf(value[key], seen)}`)
		.join("\n");
}

export const conformance = defineConformance(({ it, expect }, makeDriver, opts = {}) => {
	it("capabilities use only words from the lists", async () => {
		const driver = await makeDriver();
		const raw = data(await driver.ask("capabilities"));
		expect(isRecord(raw)).toBe(true);
		const read = capabilities(raw);
		expect(raw.version ?? null).toBe(read.version);
		for (const table of ["reads", "writes"]) {
			for (const [name, entry] of Object.entries(raw[table] ?? {})) {
				expect({ table, name, entry: read[table][name] ?? null }).toEqual({ table, name, entry: { state: entry?.state, reason: entry?.reason ?? null } });
				expect({ table, name, reason: read[table][name].reason }).not.toEqual({ table, name, reason: "unknown" });
			}
		}
	});

	it("a report has the right form as it is", async () => {
		const driver = await makeDriver();
		const raw = data(await report(driver));
		const read = readReport(raw, PARTS);
		expect(lost(raw, read)).toEqual([]);
		for (const part of PARTS) {
			const { state, reason: why, dropped } = read.parts[part];
			expect({ part, state, reason: why, dropped }).toEqual({ part, state: raw?.parts?.[part]?.state, reason: raw?.parts?.[part]?.reason ?? null, dropped: 0 });
		}
	});

	it("only the parts asked for come back", async () => {
		const driver = await makeDriver();
		for (const part of PARTS) {
			const raw = await report(driver, [part]);
			expect(Object.keys(raw?.parts ?? {})).toEqual([part]);
			expect(Object.keys(readReport(raw, [part]).parts)).toEqual([part]);
		}
	});

	it("a failed part carries no rows and a known reason", async (ctx) => {
		let judged = 0;
		const judge = (raw) => {
			for (const [part, value] of Object.entries(raw?.parts ?? {})) {
				if (value?.state !== "failed") continue;
				judged++;
				expect({ part, rows: value.rows?.length ?? 0 }).toEqual({ part, rows: 0 });
				expect(REASONS).toContain(reason(value.reason));
			}
		};
		judge(await report(await makeDriver()));
		for (const how of FAILURES) {
			const driver = await makeDriver();
			if (!(await driver.fail(how))) continue;
			const raw = await report(driver);
			const read = readReport(raw, PARTS);
			expect({ how, failed: PARTS.some((part) => read.parts[part].state === "failed") }).toEqual({ how, failed: true });
			judge(raw);
		}
		if (judged === 0) return cannot(ctx);
	});

	it("one failed part does not take the others along", async (ctx) => {
		const driver = await makeDriver();
		const before = readReport(await report(driver), PARTS);
		if (!(await driver.fail("shape", { part: "devices" }))) return cannot(ctx);
		const after = readReport(await report(driver), PARTS);
		expect(after.parts.devices.state).toBe("failed");
		for (const part of PARTS.filter((name) => name !== "devices")) expect({ part, state: after.parts[part].state }).toEqual({ part, state: before.parts[part].state });
	});

	it("plan sends nothing", async (ctx) => {
		if (opts.plan === undefined) return cannot(ctx);
		const driver = await makeDriver();
		const sent = await driver.sent();
		await driver.ask("plan", opts.plan);
		expect(await driver.sent()).toBe(sent);
	});

	it("capabilities asks the source nothing", async () => {
		const driver = await makeDriver();
		const asked = await driver.asked();
		await driver.ask("capabilities");
		expect(await driver.asked()).toBe(asked);
	});

	it("capabilities asks the source nothing after a refused key", async (ctx) => {
		const driver = await makeDriver();
		if (!(await driver.fail("refused-key"))) return cannot(ctx);
		await report(driver);
		const asked = await driver.asked();
		await driver.ask("capabilities");
		expect(await driver.asked()).toBe(asked);
	});

	const noSecret = (said, secrets) => {
		const text = textOf(said);
		for (const [index, secret] of secrets.entries()) expect({ secret: index, out: text.includes(secret) }).toEqual({ secret: index, out: false });
	};

	it("no secret gets out in an answer", async (ctx) => {
		const driver = await makeDriver();
		if (!driver.secrets?.length) return cannot(ctx);
		noSecret(await saidBy(driver, opts.plan), driver.secrets);
	});

	it("no secret gets out when the source fails", async (ctx) => {
		let judged = 0;
		for (const how of FAILURES) {
			const driver = await makeDriver();
			if (!driver.secrets?.length || !(await driver.fail(how))) continue;
			judged++;
			noSecret(await saidBy(driver, opts.plan), driver.secrets);
		}
		if (judged === 0) return cannot(ctx);
	});

	it("reading twice gives the same ids", async () => {
		const driver = await makeDriver();
		const ids = async () => {
			const read = readReport(await report(driver), PARTS);
			return Object.fromEntries(PARTS.map((part) => [part, read.parts[part].rows.map((row) => row.id)]));
		};
		const first = await ids();
		expect(await ids()).toEqual(first);
	});
});
