/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/conformance.test.vitest.mjs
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
 * @fileoverview The suite every driver has to pass (CLDMV/digby#19): run for the made-up driver `acme` on a composed
 * host, the way a driver's own tests run it, and checked against drivers with one mistake each.
 */

import { AsyncResource } from "node:async_hooks";
import { afterAll, describe, expect, it } from "vitest";
import { composeTestHost, describeConformance, testFixture } from "@cldmv/rummage/testing";
import { NETWORKS, createSource, memoryDriver, writeStandin } from "./helpers/driver-standin.mjs";

const PLAN = Object.freeze({ write: "network.dns.set", target: { network: "n-1" }, value: ["10.0.10.11"] });
const WORDS = "capabilities use only words from the lists";
const FORM = "a report has the right form as it is";
const ASKED = "only the parts asked for come back";
const FAILED = "a failed part carries no rows and a known reason";
const ALONE = "one failed part does not take the others along";
const SENDS = "plan sends nothing";
const QUIET = "capabilities asks the source nothing";
const REFUSED = "capabilities asks the source nothing after a refused key";
const SECRET = "no secret gets out in an answer";
const LEAK = "no secret gets out when the source fails";
const IDS = "reading twice gives the same ids";
const ALL = [WORDS, FORM, ASKED, FAILED, ALONE, SENDS, QUIET, REFUSED, SECRET, LEAK, IDS];

// The cases run inside the harness's probe extension, which may not call a driver's leaves. Bound here, before any
// host exists, this calls them from outside every extension.
const outside = AsyncResource.bind((fn) => fn());

const t = await composeTestHost({ ext: new URL("..", import.meta.url), packages: [writeStandin({ id: "acme" })], store: null, app: "digby" });
afterAll(() => t.close());

const acme = () => t.api.networks.driver.acme;
const makeDriver = async () => {
	await outside(() => acme().fixture("reset"));
	return {
		ask: (leaf, args) => outside(() => acme()[leaf](args)),
		sent: () => outside(() => acme().fixture("sent")),
		asked: () => outside(() => acme().fixture("asked")),
		secrets: createSource().secrets,
		fail: (how, opts) => outside(() => acme().fixture("fail", how, opts))
	};
};

await describeConformance({ describe, it, expect }, t, NETWORKS, "acme", makeDriver, { plan: PLAN });

describe("the suite itself", () => {
	const suite = () => testFixture(t, NETWORKS, "conformance");
	const brief = (results) => results.map(({ name, ok, skipped = false }) => ({ name, ok, skipped }));

	it("row 19: the suite passes for acme, with no case skipped", async () => {
		const cases = await suite();
		const results = await t.run(() => cases.check(makeDriver, { expect, plan: PLAN }));
		expect(brief(results)).toEqual(ALL.map((name) => ({ name, ok: true, skipped: false })));
	});

	it("row 20: each built-in fault is found by the case that belongs to it", async () => {
		const cases = await suite();
		const failing = async (options) => (await cases.check(() => memoryDriver(options), { expect, plan: PLAN })).filter((result) => !result.ok).map((result) => result.name);
		expect(await failing({})).toEqual([]);
		const faults = { reason: WORDS, "failed-rows": FAILED, "plan-sends": SENDS, secret: LEAK, ids: IDS, "not-data": WORDS, "extra-part": ASKED, "capabilities-asks": QUIET };
		for (const [fault, expected] of Object.entries(faults)) {
			const found = await failing({ fault });
			console.log(`row 20: ${fault} -> ${found.join("; ")}`);
			expect({ fault, found: found.includes(expected) }).toEqual({ fault, found: true });
		}
	});

	it("row 21: a driver whose fixture can't fail gets those cases as skipped", async () => {
		const cases = await suite();
		const results = await cases.check(() => memoryDriver({ canFail: false }), { expect, plan: PLAN });
		expect(results.filter((result) => !result.ok).map((result) => result.name)).toEqual([]);
		expect(results.filter((result) => result.skipped).map((result) => result.name)).toEqual([FAILED, ALONE, REFUSED, LEAK]);
	});
});
