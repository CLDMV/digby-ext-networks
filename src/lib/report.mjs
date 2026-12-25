/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/report.mjs
 *	@Date: 2026-12-24T00:07:15-08:00 (1798099635)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T13:55:07-08:00 (1798235707)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/*
 * DOES THIS REPORT HAVE THE RIGHT FORM, AND WHAT OF IT CAN BE USED (CLDMV/digby#19). The one reader of a driver's
 * report: nobody else looks at a raw one. Pure, and it never throws for what a report holds.
 */

import { address, range } from "./address.mjs";
import { PARTS, PARTSTATES, isRecord, reason } from "./contract.mjs";

/** The most that is taken from a source: characters of a text and of an id, entries of a list, rows of a part. */
const MOST = Object.freeze({ text: 1024, id: 256, list: 256, rows: 10_000 });

const text = (value) => (typeof value === "string" && value.length <= MOST.text ? value : null);
const ident = (value) => (typeof value === "string" && value && value.length <= MOST.id ? value : null);
const time = (value) => (typeof value === "string" && /^\d{4}-\d\d-\d\dT[\d:.]{5,20}(Z|[+-]\d\d:\d\d)$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : null);
const flag = (value) => (typeof value === "boolean" ? value : null);
const number = (value) => (Number.isFinite(value) ? value : null);
const oneOf = (...words) => (value) => (words.includes(value) ? value : null);
const shape = (value, fields) => Object.fromEntries(Object.entries(fields).map(([key, read]) => [key, read(Object.hasOwn(value, key) ? value[key] : undefined)]));
const record = (fields) => (value) => (isRecord(value) ? shape(value, fields) : null);
const list = (read) => (value) => (Array.isArray(value) ? value.slice(0, MOST.list).map(read).filter((item) => item !== null) : []);

/** The fields of a row besides `id`, per part. */
const ROWS = {
	networks: {
		name: text,
		vlan: number,
		purpose: oneOf("home", "guest", "other"),
		ranges: list(text),
		gateway: text,
		dhcp: record({ enabled: flag, range: record({ from: text, to: text }), lease: number }),
		dns: record({ servers: list(text), automatic: flag, domain: text })
	},
	devices: {
		mac: text,
		guest: flag,
		name: record({ given: text, reported: text, full: text }),
		shared: flag,
		online: flag,
		seen: time,
		tags: list(text),
		addresses: list(record({ value: text, network: text, fixed: flag })),
		hints: record({ addresses: list(text) })
	},
	routes: { range: text, device: text, advertised: flag, approved: flag }
};

/** `dns` has three kinds of row, each with its own fields. */
const DNS = {
	forward: { kind: oneOf("forward"), domain: text, to: text, enabled: flag },
	split: { kind: oneOf("split"), domain: text, to: list(text) },
	settings: { kind: oneOf("settings"), upstream: record({ servers: list(text) }), override: flag, magic: flag, search: list(text) }
};

/** The fields a row is read by, or null for something that isn't a row of this part. */
function fieldsOf(part, row) {
	if (!isRecord(row)) return null;
	if (part !== "dns") return ROWS[part];
	// There is one settings row, and its id is fixed.
	if (row.kind === "settings" && row.id !== "settings") return null;
	return typeof row.kind === "string" && Object.hasOwn(DNS, row.kind) ? DNS[row.kind] : null;
}

/**
 * A row with every address in its one written form, or null when an address or a range of its own can't be read: that
 * row isn't used. A hint that is no address is left out. Elsewhere such a text stays as the source gave it, since a
 * server can be a host name or carry a port.
 */
function addressed(part, row, wire) {
	const soft = (text) => (text === null ? null : (address(text, wire) ?? text));
	if (part === "networks") {
		const ranges = row.ranges.map((text) => range(text, wire));
		if (ranges.includes(null)) return null;
		const dhcp = row.dhcp?.range ? { ...row.dhcp, range: { from: soft(row.dhcp.range.from), to: soft(row.dhcp.range.to) } } : row.dhcp;
		const dns = row.dns ? { ...row.dns, servers: row.dns.servers.map(soft) } : row.dns;
		return { ...row, ranges, gateway: soft(row.gateway), dhcp, dns };
	}
	if (part === "devices") {
		const addresses = row.addresses.map((item) => ({ ...item, value: address(item.value, wire) }));
		if (addresses.some((item) => item.value === null)) return null;
		const hints = row.hints ? { addresses: row.hints.addresses.map((text) => address(text, wire)).filter((text) => text !== null) } : row.hints;
		return { ...row, addresses, hints };
	}
	if (part === "dns") {
		if (row.kind === "forward") return { ...row, to: soft(row.to) };
		if (row.kind === "split") return { ...row, to: row.to.map(soft) };
		return { ...row, upstream: row.upstream ? { servers: row.upstream.servers.map(soft) } : row.upstream };
	}
	return row;
}

/** The usable rows. A row without a usable id (`unnamed`) is missing and nobody can say which; a repeated id is not. */
function readRows(part, rows, wire) {
	const kept = [];
	const seen = new Set();
	const unsure = [];
	let dropped = 0;
	let unnamed = false;
	for (const row of rows) {
		const fields = fieldsOf(part, row);
		const id = fields ? ident(row.id) : null;
		if (id === null) {
			dropped++;
			unnamed = true;
			continue;
		}
		if (seen.has(id)) {
			dropped++;
			continue;
		}
		seen.add(id);
		const read = shape(row, fields);
		const clean = wire ? addressed(part, read, wire) : read;
		if (!clean) {
			dropped++;
			unsure.push(id);
			continue;
		}
		kept.push({ id, ...clean });
	}
	return { rows: kept, dropped, unnamed, unsure };
}

function readPart(part, value, wire) {
	const given = isRecord(value) ? value : {};
	const state = PARTSTATES.includes(given.state) ? given.state : null;
	if (state === null || (state !== "failed" && !(Array.isArray(given.rows) && given.rows.length <= MOST.rows))) return { state: "failed", reason: "shape", retry: null, rows: [], dropped: 0, unsure: [] };
	const after = given.retry?.after;
	const retry = Number.isInteger(after) && after >= 1 && after <= 86400 ? { after } : null;
	const { rows, dropped, unnamed, unsure } = state === "failed" ? { rows: [], dropped: 0, unnamed: false, unsure: [] } : readRows(part, given.rows, wire);
	const lost = unnamed && state === "complete";
	const why = state === "complete" ? null : (reason(given.reason) ?? "unknown");
	return { state: lost ? "partial" : state, reason: lost ? "rows-dropped" : why, retry, rows, dropped, unsure };
}

/**
 * @param {unknown} answer — what a driver's `report` leaf answered
 * @param {string[]} asked — the parts asked for; others are dropped
 * @param {{ octets: Function, inner: Function, text: Function, range: Function }} [wire] — `self.wire.address`; without
 *   it the addresses stay as given (the conformance suite, which judges only the form)
 * @returns {{ source: { id: string|null }, parts: Record<string, { state: string, reason: string|null, retry: { after: number }|null, rows: object[], dropped: number, unsure: string[] }> }}
 */
export function readReport(answer, asked, wire) {
	const given = isRecord(answer) ? answer : {};
	const parts = isRecord(given.parts) ? given.parts : {};
	const wanted = PARTS.filter((part) => Array.isArray(asked) && asked.includes(part));
	return {
		source: { id: ident(given.source?.id) },
		parts: Object.fromEntries(wanted.map((part) => [part, readPart(part, parts[part], wire)]))
	};
}
