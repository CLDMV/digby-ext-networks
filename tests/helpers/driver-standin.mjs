/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: tests/helpers/driver-standin.mjs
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
 * @fileoverview Made-up network drivers for the contract suites (CLDMV/digby#19): no vendor, example names and
 * addresses only.
 *
 * - `createSource` is the made-up source behind a driver. It is written into each stand-in package from its own text,
 *   so it uses nothing outside itself.
 * - `writeStandin` writes a driver package into a scratch folder: package name, id, `provides` and the text of each
 *   leaf are parameters.
 * - `memoryDriver` is the same source as a conformance fixture without a host.
 */

import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RUNTIME_IMPORT, linkRuntime, scratchDir } from "@cldmv/rummage/testing";

export const NETWORKS = "@cldmv/digby-ext-networks";
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/**
 * @param {{ fault?: string|null, canFail?: boolean }} [options] — `fault` builds one mistake in; `canFail: false` is a
 *   source that can't be made to fail
 */
export function createSource({ fault = null, canFail = true } = {}) {
	const key = "example-key-abc123";
	const codes = { unreachable: "unreachable", "refused-key": "refused-key", shape: "shape" };
	const rows = {
		networks: [
			{
				id: "n-1",
				name: "Home",
				vlan: 1,
				purpose: "home",
				ranges: ["10.0.10.0/24"],
				gateway: "10.0.10.1",
				dhcp: { enabled: true, range: { from: "10.0.10.100", to: "10.0.10.200" }, lease: 86400 },
				dns: { servers: ["10.0.10.11"], automatic: false, domain: "example.net" }
			}
		],
		devices: [
			{
				id: "d-1",
				mac: "00:00:5e:00:53:01",
				guest: false,
				name: { given: "printer", reported: "printer", full: "printer.example.net" },
				shared: false,
				online: true,
				seen: "2026-12-01T00:00:00Z",
				tags: ["office"],
				addresses: [{ value: "10.0.10.20", network: "n-1", fixed: true }],
				hints: { addresses: ["10.0.11.20"] }
			}
		],
		routes: [{ id: "r-1", range: "10.0.20.0/24", device: "d-1", advertised: true, approved: false }],
		dns: [
			{ id: "f-1", kind: "forward", domain: "example.com", to: "10.0.10.53", enabled: true },
			{ id: "example.org", kind: "split", domain: "example.org", to: ["10.0.10.53"] },
			{ id: "settings", kind: "settings", upstream: { servers: ["10.0.10.53"] }, override: false, magic: true, search: ["example.net"] }
		]
	};
	let sent = 0;
	let asked = 0;
	let readings = 0;
	let failing = null;
	let thrown = null;
	let probing = false;
	return {
		secrets: [key],
		capabilities() {
			if (fault === "capabilities-asks") asked++;
			const reads = {
				networks: { state: "ready" },
				devices: { state: "limited", reason: "offline-needs-login" },
				fixed: { state: "none", reason: fault === "reason" ? "because the router said so" : "needs-login" },
				dns: { state: "ready" }
			};
			return { version: "9.4.0", reads, writes: { "network.dns.set": { state: "ready" }, "address.fixed.set": { state: "off", reason: "switched-off" } } };
		},
		report({ parts }) {
			asked++;
			readings++;
			if (fault === "secret" && failing) throw new Error(`refused ${key}`);
			const names = fault === "extra-part" && !parts.includes("routes") ? [...parts, "routes"] : parts;
			const out = {};
			for (const part of names) {
				const copy = structuredClone(rows[part]);
				if (fault === "ids") for (const row of copy) row.id = `${row.id}-${readings}`;
				const broken = failing !== null && (failing.part === null || failing.part === part);
				if (!broken) out[part] = { state: "complete", rows: copy };
				else out[part] = { state: "failed", reason: codes[failing.how], ...(fault === "failed-rows" ? { rows: copy } : null) };
			}
			return { source: { id: "c-1" }, parts: out };
		},
		plan() {
			if (fault === "plan-sends") sent++;
			return { steps: [] };
		},
		fixture: {
			sent: () => sent,
			asked: () => asked,
			thrown: () => thrown,
			probing: () => probing,
			fail(how, opts) {
				if (!canFail) return false;
				failing = { how, part: opts?.part ?? null };
				return true;
			},
			throws(error) {
				thrown = error;
			},
			probe() {
				probing = true;
			},
			reset() {
				sent = 0;
				asked = 0;
				readings = 0;
				failing = null;
				thrown = null;
				probing = false;
			}
		}
	};
}

/** The same source as a fixture for the suite, without a host. */
export function memoryDriver(options) {
	const source = createSource(options);
	return {
		ask: async (leaf, args) => source[leaf](args),
		sent: source.fixture.sent,
		asked: source.fixture.asked,
		secrets: source.secrets,
		fail: source.fixture.fail
	};
}

/**
 * What a driver hands to `register`.
 * @param {string} id
 * @param {{ base?: string, writes?: boolean }} [opts] — `base`: the api folder of its leaves
 */
export function descriptor(id, { base = `networks/driver/${id}`, writes = true } = {}) {
	const at = base.split("/").join(".");
	const names = writes ? ["capabilities", "report", "plan", "apply", "check"] : ["capabilities", "report"];
	return { id, kind: "lan", title: `${id[0].toUpperCase()}${id.slice(1)}`, leaves: Object.fromEntries(names.map((name) => [name, `${at}.${name}`])) };
}

/**
 * Write one made-up driver package and return its folder (a `composeTestHost` `packages` entry).
 * @param {object} opts
 * @param {string} opts.id — the id it registers at activate
 * @param {string} [opts.name] — its package name
 * @param {string} [opts.base] — the folder below `src/api` its leaves are in
 * @param {string[]} [opts.provides] — the ids its manifest declares
 * @param {boolean} [opts.writes] — register with `plan`, `apply` and `check`
 * @param {boolean} [opts.keeps] — its `deactivate` doesn't remove the registration
 * @param {Record<string, string>} [opts.leaves] — leaf name to source text, replacing the standard one
 * @returns {string}
 */
export function writeStandin({ id, name = `@cldmv/digby-ext-networks-driver-${id}`, base = `networks/driver/${id}`, provides = [id], writes = true, keeps = false, leaves = {} }) {
	const dir = scratchDir(`driver-${id}-`);
	linkRuntime(dir);
	mkdirSync(path.join(dir, "node_modules", "@cldmv"), { recursive: true });
	symlinkSync(ROOT, path.join(dir, "node_modules", "@cldmv", "digby-ext-networks"), "dir");

	const folder = base.split("/").at(-1);
	const at = base.split("/").join(".");
	const lib = `${"../".repeat(base.split("/").length + 1)}lib/source.mjs`;
	const withSource = (body) => `import { source } from "${lib}";\n\n${body}\n`;
	const texts = {
		[folder]: `import { self } from ${RUNTIME_IMPORT};

let off = null;

export function activate() {
	off = self.networks.driver.register(${JSON.stringify(descriptor(id, { base, writes }))});
}

export function deactivate() {
	${keeps ? "" : "off?.();"}
	off = null;
}

/** Register as this package, from the test. */
export function join(given) {
	return self.networks.driver.register(given);
}
`,
		capabilities: `import { self } from ${RUNTIME_IMPORT};
${withSource(`export default async function capabilities() {
	const thrown = source.fixture.thrown();
	if (thrown) throw Object.assign(new Error(thrown.message), thrown.code ? { code: thrown.code } : null);
	const answer = source.capabilities();
	// A leaf of this package that nobody else may call: it answers only while this code runs as this package.
	answer.reads.networks = { state: await self.${at}.own() };
	// A getter in the answer: whose code reads it must not lend it anything.
	if (source.fixture.probing())
		Object.defineProperty(answer, "version", {
			enumerable: true,
			get: () => {
				try {
					return String(self.host.settings.owner());
				} catch {
					return "nobody";
				}
			}
		});
	return answer;
}`)}`,
		own: `export default function own() {\n\treturn "limited";\n}\n`,
		report: withSource("export default async function report(args) {\n\treturn source.report(args);\n}"),
		plan: withSource("export default async function plan(args) {\n\treturn source.plan(args);\n}"),
		apply: "export default async function apply() {\n\treturn {};\n}\n",
		check: "export default async function check() {\n\treturn {};\n}\n",
		fixture: withSource("export default function fixture(op, ...args) {\n\treturn source.fixture[op](...args);\n}"),
		...leaves
	};

	// rummage finds a package's api folder through `exports["./api"]`; without it, only a folder named as the package is.
	const entry = `./src/api/${base}/${folder}.mjs`;
	const exported = { ".": entry, "./api": entry, "./package.json": "./package.json" };
	const opened = ["capabilities", "report", "plan", "apply", "check"].map((leaf) => [`/${at}.${leaf}`, [NETWORKS]]);
	const manifest = {
		protocol: { version: "1.0" },
		i18n: { prefix: folder },
		requires: [NETWORKS],
		provides: { "networks.driver": provides },
		callers: Object.fromEntries(opened)
	};
	const files = {
		"package.json": JSON.stringify({ name, version: "0.0.1", type: "module", private: true, main: entry, exports: exported, dependencies: { [NETWORKS]: "*" } }, null, "\t") + "\n",
		"rummage.manifest.mjs": `export default ${JSON.stringify(manifest, null, "\t")};\n`,
		"src/lib/source.mjs": `export const source = (${createSource.toString()})();\n`,
		...Object.fromEntries(Object.entries(texts).map(([leaf, body]) => [`src/api/${base}/${leaf}.mjs`, body]))
	};
	for (const [rel, body] of Object.entries(files)) {
		mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
		writeFileSync(path.join(dir, rel), body);
	}
	return dir;
}
