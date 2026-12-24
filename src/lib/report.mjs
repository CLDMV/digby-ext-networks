/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/report.mjs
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
 * DOES THIS REPORT HAVE THE RIGHT FORM, AND WHAT OF IT CAN BE USED (CLDMV/digby#19). The one reader of a driver's
 * report: nobody else looks at a raw one. Pure, and it never throws for what a report holds.
 */

import { PARTS, PARTSTATES, isRecord, reason } from "./contract.mjs";

const text = (value) => (typeof value === "string" ? value : null);
const flag = (value) => (typeof value === "boolean" ? value : null);
const number = (value) => (Number.isFinite(value) ? value : null);
const oneOf = (...words) => (value) => (words.includes(value) ? value : null);
const shape = (value, fields) => Object.fromEntries(Object.entries(fields).map(([key, read]) => [key, read(Object.hasOwn(value, key) ? value[key] : undefined)]));
const record = (fields) => (value) => (isRecord(value) ? shape(value, fields) : null);
const list = (read) => (value) => (Array.isArray(value) ? value.map(read).filter((item) => item !== null) : []);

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
		seen: text,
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

/** The usable rows. A row without an id (`unnamed`) is missing and nobody can say which; a repeated id is not. */
function readRows(part, rows) {
	const kept = [];
	const seen = new Set();
	let dropped = 0;
	let unnamed = false;
	for (const row of rows) {
		const fields = fieldsOf(part, row);
		const id = fields ? row.id : null;
		if (typeof id !== "string" || !id) {
			dropped++;
			unnamed = true;
			continue;
		}
		if (seen.has(id)) {
			dropped++;
			continue;
		}
		seen.add(id);
		kept.push({ id, ...shape(row, fields) });
	}
	return { rows: kept, dropped, unnamed };
}

function readPart(part, value) {
	const given = isRecord(value) ? value : {};
	const state = PARTSTATES.includes(given.state) ? given.state : null;
	if (state === null || (state !== "failed" && !Array.isArray(given.rows))) return { state: "failed", reason: "shape", retry: null, rows: [], dropped: 0, unsure: [] };
	const after = given.retry?.after;
	const retry = Number.isInteger(after) && after >= 1 && after <= 86400 ? { after } : null;
	const { rows, dropped, unnamed } = state === "failed" ? { rows: [], dropped: 0, unnamed: false } : readRows(part, given.rows);
	const lost = unnamed && state === "complete";
	const why = state === "complete" ? null : (reason(given.reason) ?? "unknown");
	return { state: lost ? "partial" : state, reason: lost ? "rows-dropped" : why, retry, rows, dropped, unsure: [] };
}

/**
 * @param {unknown} answer — what a driver's `report` leaf answered
 * @param {string[]} asked — the parts asked for; others are dropped
 * @returns {{ source: { id: string|null }, parts: Record<string, { state: string, reason: string|null, retry: { after: number }|null, rows: object[], dropped: number, unsure: string[] }> }}
 */
export function readReport(answer, asked) {
	const given = isRecord(answer) ? answer : {};
	const parts = isRecord(given.parts) ? given.parts : {};
	const wanted = PARTS.filter((part) => Array.isArray(asked) && asked.includes(part));
	const source = given.source?.id;
	return {
		source: { id: typeof source === "string" && source ? source : null },
		parts: Object.fromEntries(wanted.map((part) => [part, readPart(part, parts[part])]))
	};
}
