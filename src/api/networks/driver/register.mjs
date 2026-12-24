/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/api/networks/driver/register.mjs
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
 * `self.networks.driver.register(descriptor)` — a driver package registers itself here (CLDMV/digby#19). A surface
 * leaf: only code below `networks.driver.` may call it. The registrant is this leaf's caller (slothlet's caller
 * metadata, the leaf is identity-scoped), never an argument, and it registers only an id its manifest `provides`.
 * It hands over the api paths of its own leaves, never functions, and the descriptor is read as data: nothing of the
 * registrant runs here.
 */

import { types } from "node:util";
import { self } from "@cldmv/rummage/runtime";
import { KINDS, isRecord } from "../../../lib/contract.mjs";
import { add } from "../../../lib/drivers.mjs";

const WHERE = "self.networks.driver.register";
/** Leaves in the same place as the drivers' own folders. */
const RESERVED = Object.freeze(["register", "list", "changed"]);
const REQUIRED = Object.freeze(["capabilities", "report"]);
const WRITING = Object.freeze(["plan", "apply", "check"]);
const KEYS = Object.freeze(["id", "kind", "title", "leaves"]);

/**
 * The own values of one object of the descriptor, read without running any of its code: a getter or a Proxy trap would
 * run in this leaf, with the permissions of `networks`.
 */
function dataOf(value, at, refuse) {
	if (types.isProxy(value)) throw refuse(at || "descriptor", `${at || "the descriptor"} is a Proxy — hand over plain data`);
	if (!isRecord(value)) return {};
	const out = {};
	for (const [key, property] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
		if (!property.enumerable) continue;
		const field = at ? `${at}.${key}` : key;
		if (!("value" in property)) throw refuse(field, `${field} is a getter — hand over plain data`);
		out[key] = property.value;
	}
	return out;
}

/**
 * @param {{ id: string, kind: "lan"|"overlay", title: string, leaves: { capabilities: string, report: string, plan?: string, apply?: string, check?: string } }} descriptor
 * @returns {() => void} removes this registration
 * @throws {Error} PERMISSION_DENIED for a caller that does not provide the id, invalid-request for a wrong descriptor
 */
export function register(descriptor) {
	const owner = self.slothlet.metadata.caller()?.baseModuleID ?? null;
	if (typeof owner !== "string" || !owner) throw self.host.errors.answer("PERMISSION_DENIED", `${WHERE}: only an extension registers a driver (no calling extension)`);
	const refuse = (field, why) => self.host.errors.answer("invalid-request", `${WHERE}: ${why}`, { field });
	const given = dataOf(descriptor, "", refuse);
	const { id, kind, title, leaves } = given;
	if (typeof id !== "string" || !/^[a-z0-9-]+$/.test(id) || RESERVED.includes(id)) throw refuse("id", `an id is lower-case letters, digits and hyphens, and not one of ${RESERVED.join(", ")}`);
	if (self.host.callback.owner("networks.driver", id) !== owner)
		throw self.host.errors.answer("PERMISSION_DENIED", `${WHERE}: '${id}' is not provided by ${owner} — a driver package declares its id in its manifest: provides: { "networks.driver": ["${id}"] }`);
	if (!KINDS.includes(kind)) throw refuse("kind", `kind is one of ${KINDS.join(", ")}`);
	if (typeof title !== "string" || !title.trim()) throw refuse("title", "a driver needs a title");
	const named = dataOf(leaves, "leaves", refuse);
	const has = (name) => named[name] !== undefined && named[name] !== null;
	const missing = REQUIRED.filter((name) => !has(name));
	if (missing.length) throw refuse(`leaves.${missing[0]}`, `leaves.${missing[0]} is required`);
	const present = WRITING.filter(has);
	if (present.length !== 0 && present.length !== WRITING.length) throw refuse("leaves", `${WRITING.join(", ")} come together or not at all`);
	const kept = {};
	for (const name of [...REQUIRED, ...WRITING].filter(has)) {
		const path = named[name];
		if (typeof path === "function") throw refuse(`leaves.${name}`, `leaves.${name} is a function — hand over the api path of one of your own leaves ("networks.driver.${id}.${name}"), not the function`);
		if (typeof path !== "string") throw refuse(`leaves.${name}`, `leaves.${name} is not an api path`);
		kept[name] = self.host.callback.check(owner, path);
	}
	const unknown = [
		...Object.keys(given).filter((key) => !KEYS.includes(key)),
		...Object.keys(named)
			.filter((key) => !REQUIRED.includes(key) && !WRITING.includes(key))
			.map((key) => `leaves.${key}`)
	];
	if (unknown.length) throw refuse(unknown[0], `unknown key '${unknown[0]}'`);
	return add(Object.freeze({ id, kind, title, owner, leaves: Object.freeze(kept), writes: present.length === WRITING.length }));
}
