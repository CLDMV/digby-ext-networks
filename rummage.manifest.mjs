/**
 *
 *	@Project: @cldmv/digby-ext-networks
 *	@Filename: rummage.manifest.mjs
 *	@Date: 2026-12-23T23:47:18-08:00 (1798098438)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-23T23:47:18-08:00 (1798098438)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/*
 * THE manifest — rummage discovers this package by this file's PRESENCE and reads
 * its default export. Almost everything is derived, so this stays small:
 *
 *   id / slug     from the package name        version   from package.json
 *   main          from package.json `main`     browser   the "./view" exports subpath
 *   activationEvents  defaults to ["onStartup"]
 *   contributes   auto-loaded from rummage.manifest.jsonv when that file exists
 *   displayName / description  from <i18n.prefix>.displayName / .description
 *
 * THE SECTIONAL LAYOUT (every extension, and any separable core section, uses it):
 *   src/api/networks/   node slothlet leaves — the ext-host mounts them at
 *                       ext.<app>.networks.*; siblings reach each other via `self`
 *   src/view/networks/  composed RENDERER leaves — the folder's presence opts the
 *                       package into view composition (same mount, renderer instance)
 *   src/lib/            internal shared code + framework-called hooks (server-attach)
 *   sql/                declarative schema + settings (drizzle; `rummage generate`)
 *
 * Declare only what rummage cannot know:
 *   protocol.version   which extension protocol this targets (absent FAILS CLOSED)
 *   i18n.prefix        your app's i18n namespace; {slug} is expanded
 *   required           true if the user must not be able to disable it
 *   platforms          ["desktop"] etc. — omit to activate everywhere
 *   server.attach      an exports subpath exporting attachServer(app, host), for web
 */

export default {
	protocol: { version: "1.0" },
	i18n: { prefix: "networks" },
	// Only drivers register (CLDMV/digby#19): rummage lets exactly the code below `networks.driver.` call a surface
	// leaf, without an entry in the app. So it is not in `public` as well.
	surfaces: { driver: ["driver.register"] },
	// `register` reads who is calling.
	identityScoped: ["driver.register"],
	// The suite every driver has to pass (docs/networks.md, "Writing a driver").
	testing: { conformance: "./src/lib/conformance.mjs#conformance" }
};
