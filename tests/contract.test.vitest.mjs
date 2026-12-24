/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/contract.test.vitest.mjs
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
 * @fileoverview The words of the driver contract, no vendor's name in the source, and what `ask` does with a driver
 * that has no `plan` or that throws (CLDMV/digby#19). `ask` is read here over a made-up `self`, since no leaf of this
 * slice calls `plan`.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { REASONS, WRITES, capabilities, reason } from "../src/lib/contract.mjs";
import { add, ask, clear } from "../src/lib/drivers.mjs";

const host = vi.hoisted(() => ({ check: null, call: null }));
vi.mock("@cldmv/rummage/runtime", () => ({
	self: { host: { callback: { check: (...args) => host.check(...args), call: (...args) => host.call(...args) } } }
}));

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const entry = () => ({ id: "acme", kind: "lan", title: "Acme", owner: "@example/acme", writes: false, leaves: { capabilities: "a.capabilities", report: "a.report" } });

describe("the driver contract", () => {
	beforeEach(() => {
		clear();
		host.check = vi.fn();
		host.call = vi.fn(async () => ({}));
	});

	it("row 9: a capability that isn't listed is none", () => {
		const out = capabilities({ reads: { networks: { state: "ready" }, devices: { state: "sometimes" } }, writes: { "network.dns.set": { state: "off" }, "made.up": { state: "ready" } } });
		expect(Object.keys(out.reads)).toEqual(["networks", "devices", "fixed", "routes", "dns"]);
		expect(out.reads.routes).toEqual({ state: "none", reason: null });
		expect(out.reads.devices).toEqual({ state: "none", reason: null });
		expect(Object.keys(out.writes)).toEqual([...WRITES]);
		expect(out.writes["route.approve"]).toEqual({ state: "none", reason: null });
		for (const answer of [null, "ready", 3, []]) {
			const none = capabilities(answer);
			expect(Object.values({ ...none.reads, ...none.writes })).toEqual(Array(17).fill({ state: "none", reason: "shape" }));
		}
	});

	it("row 10: an unknown reason becomes unknown, and its text is gone", () => {
		const sentence = "the router at 10.0.10.1 said no";
		expect(reason("made-up")).toBe("unknown");
		expect(reason(sentence)).toBe("unknown");
		expect(reason(null)).toBeNull();
		for (const code of REASONS) expect(reason(code)).toBe(code);
		const out = capabilities({ reads: { dns: { state: "off", reason: sentence } }, writes: { "route.approve": { state: "off", reason: "made-up" } } });
		expect(out.reads.dns).toEqual({ state: "off", reason: "unknown" });
		expect(out.writes["route.approve"]).toEqual({ state: "off", reason: "unknown" });
		expect(JSON.stringify(out)).not.toContain("10.0.10.1");
	});

	it("row 22: no file in src names a vendor", () => {
		const files = readdirSync(SRC, { recursive: true, withFileTypes: true }).filter((item) => item.isFile());
		expect(files.length).toBeGreaterThan(8);
		const named = files.map((item) => path.join(item.parentPath, item.name)).filter((file) => /unifi|ubiquiti|tailscale/i.test(readFileSync(file, "utf8")));
		expect(named.map((file) => path.relative(SRC, file))).toEqual([]);
	});

	it("row 8 (ask): without plan, ask calls nothing", async () => {
		add(entry());
		for (const leaf of ["plan", "apply", "check"]) expect(await ask("acme", leaf, {})).toEqual({ reason: "switched-off" });
		expect(await ask("nobody", "plan")).toEqual({ reason: "driver-off" });
		expect(host.check).not.toHaveBeenCalled();
		expect(host.call).not.toHaveBeenCalled();
	});

	it("row 11 (ask): nothing of a driver's error gets out", async () => {
		add(entry());
		const lines = [];
		const spies = ["debug", "info", "log", "warn", "error"].map((level) => vi.spyOn(console, level).mockImplementation((...args) => void lines.push(args.map(String).join(" "))));
		try {
			for (const code of [undefined, "action-deadline", "action-conflict", "not-found"]) {
				lines.length = 0;
				host.call = vi.fn(async () => {
					throw Object.assign(new Error("refused for key abc123 at 10.0.10.1"), code ? { code } : null);
				});
				expect(await ask("acme", "report", { parts: [] })).toEqual({ reason: "driver-error" });
				expect(host.call.mock.calls).toEqual([["@example/acme", "a.report", { parts: [] }]]);
				expect(lines).toEqual(["[networks] driver acme: report: driver-error"]);
			}
			// An answer that isn't data is no answer: every reader finds the wrong form.
			lines.length = 0;
			host.call = vi.fn(async () => ({ version: "9.4.0", refresh: () => {} }));
			expect(await ask("acme", "capabilities")).toEqual({ answer: null });
			expect(lines).toEqual(["[networks] driver acme: capabilities: shape"]);
			// What the driver changes afterwards doesn't reach the answer.
			const given = { reads: { dns: { state: "ready" } } };
			host.call = vi.fn(async () => given);
			const { answer } = await ask("acme", "capabilities");
			given.reads.dns.state = "off";
			expect(answer.reads.dns.state).toBe("ready");
		} finally {
			for (const spy of spies) spy.mockRestore();
		}
	});

	it("row 11 (late): a driver that doesn't answer is a driver-error, and its late answer changes nothing", async () => {
		add(entry());
		vi.useFakeTimers();
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			for (const [leaf, limit] of [
				["capabilities", 5_000],
				["report", 120_000]
			]) {
				let answerNow;
				host.call = vi.fn(() => new Promise((resolve) => (answerNow = resolve)));
				let out = "waiting";
				void ask("acme", leaf).then((result) => (out = result));
				await vi.advanceTimersByTimeAsync(limit - 1);
				expect(out).toBe("waiting");
				await vi.advanceTimersByTimeAsync(1);
				expect(out).toEqual({ reason: "driver-error" });
				answerNow({});
				await vi.advanceTimersByTimeAsync(0);
				expect(out).toEqual({ reason: "driver-error" });
			}
			// One that answers in time leaves no timer behind.
			host.call = vi.fn(async () => ({}));
			expect(await ask("acme", "report")).toEqual({ answer: {} });
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			warn.mockRestore();
			vi.useRealTimers();
		}
	});
});
