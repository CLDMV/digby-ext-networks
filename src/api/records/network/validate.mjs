/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/api/records/network/validate.mjs
 *	@Date: 2026-12-25T13:55:07-08:00 (1798235707)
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
 * WHO MAY CHANGE WHAT OF A `network` (CLDMV/digby#19). `driver`, `external` and `name` are the source's and only this
 * package writes them; `note` and `range` are a person's. It only reads.
 */

import { self } from "@cldmv/rummage/runtime";
import { change } from "../../../lib/access.mjs";
import { address } from "../../../lib/address.mjs";
import { isRecord } from "../../../lib/contract.mjs";

const OWN = "@cldmv/digby-ext-networks";
const SOURCE = Object.freeze(["driver", "external", "name"]);
const PERSON = Object.freeze(["note", "range"]);

const refuse = (code, message, field) => self.host.errors.answer(code, message, { field });

/** Both ends in their one written form: addresses of one kind, `from` not above `to`. */
function ends(value) {
	const wire = self.wire.address;
	const [from, to] = isRecord(value) ? [address(value.from, wire), address(value.to, wire)] : [null, null];
	if (from === null || to === null) throw refuse("invalid-field", "A range needs two addresses", "range");
	const [low, high] = [wire.octets(from), wire.octets(to)];
	if (low.length !== high.length) throw refuse("invalid-field", "Both ends of a range are addresses of one kind", "range");
	const above = low.findIndex((octet, i) => octet !== high[i]);
	if (above >= 0 && low[above] > high[above]) throw refuse("invalid-field", "A range starts at its lower address", "range");
	return { from, to };
}

export async function validate(mutation, current, by) {
	if (mutation.op === "delete") throw refuse("PERMISSION_DENIED", "A network record isn't deleted", "id");
	const own = by?.module === OWN;
	if (!own) {
		// Not by `by.module`: what a page writes comes as the host's own module. Work without a person is refused here too.
		await change(self, "records.network");
		if (mutation.op !== "update") throw refuse("PERMISSION_DENIED", "A network comes from its source", "recordType");
	}
	const allowed = own ? SOURCE : PERSON;
	const foreign = Object.keys(mutation.fields ?? {}).find((field) => !allowed.includes(field));
	if (foreign) throw refuse("PERMISSION_DENIED", own ? `'${foreign}' is a person's` : `'${foreign}' comes from the source`, foreign);
	const range = mutation.fields?.range;
	if (range === undefined || range === null) return undefined;
	return { fields: { ...mutation.fields, range: ends(range) } };
}
