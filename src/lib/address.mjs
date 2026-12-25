/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: src/lib/address.mjs
 *	@Date: 2026-12-25T13:54:09-08:00 (1798235649)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-25T13:54:09-08:00 (1798235649)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/*
 * WHICH ADDRESS DOES THIS TEXT MEAN, AND HOW IS IT WRITTEN (CLDMV/digby#19). Others compare addresses as text, so
 * every one goes through here. `wire` is `self.wire.address`, handed in.
 */

/**
 * The one written form of an address. A mapped IPv4 address (`::ffff:10.0.10.5`) is the IPv4 address; a translated or
 * tunnelled one is an IPv6 address of its own.
 * @param {unknown} text
 * @param {{ octets: Function, inner: Function, text: Function }} wire
 * @returns {string|null} null for a text that is no address
 */
export function address(text, wire) {
	const octets = typeof text === "string" ? wire.octets(text) : null;
	if (!octets) return null;
	const carried = wire.inner(octets);
	return wire.text(carried?.form === "mapped" ? carried.octets : octets);
}

/**
 * The one written form of a range: its network and the length, whatever host bits were set.
 * @param {unknown} text
 * @param {{ range: Function, text: Function }} wire
 * @returns {string|null} null for a text that is no range
 */
export function range(text, wire) {
	const read = typeof text === "string" ? wire.range(text) : null;
	return read ? `${wire.text(read.octets)}/${read.length}` : null;
}
