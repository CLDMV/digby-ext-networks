# `networks` extension

> Networks — built on @cldmv/rummage.

| | |
|---|---|
| **id** | `networks` |
| **node half** | `src/api/networks/` → `ext.<app>.networks.*` |
| **renderer half** | `src/view/networks/` (composed; folder presence opts in) |
| **required** | no |
| **activation** | `onStartup` |
| **soft deps** | — |

## What it does

TODO: describe the user-facing behaviour and where it shows up in the shell.

## The sectional layout

Both halves are slothlet trees mounted at `ext.<app>.networks` — the node tree on the
ext-host, the view tree on the renderer's composed instance. Sibling leaves reach each other
through `self`; other extensions reach you through `self.ext.<app>.<slug>.*` (permission-
gated); shared non-leaf code lives in `src/lib/` (directly importable, shared across
instances). Remember the EXTENT RULE: `self`/scoped bindings only dereference inside a call
that entered through the composed api — capture what a stored closure needs during
`activate()`/your render (`context.own` is your own composed node, handed to you).

## How sources are read

`networks` asks each driver by itself and keeps what it answered. A router or other `lan` driver is asked for its devices every minute and for its networks and DNS every 10 minutes; an `overlay` driver every 5 minutes for devices and every 10 for the rest. These pauses are settings, from 10 seconds to one hour. A part the driver says it can't read isn't asked for, and what is already stored of it stays.

After a failure the next try depends on the reason (see the table of reason codes). Some reasons hold the whole driver, so that one refused key isn't tried again by the other parts. Such a wait is the driver's, and each part also has its own; a part is asked when both are over, and what the page shows is the longer one. An answer ends the driver's wait. Waits are kept across a restart. A reading is given up after two minutes and tried again, and an answer that comes after that is thrown away.

A wait ends when its time is over, or before that:

| what happens | which waits it ends | a reading that is running |
|---|---|---|
| **Read now**, or a source is taken over | all, except after a changed certificate | counts, and the driver is read once more |
| the driver says it has changed | all | is thrown away |
| the driver registers (after a start, or when it is switched on) | those after `not-configured` and `driver-off` | is thrown away |

Changing a pause in the settings counts from the next answer on. While a driver is switched off nothing is asked and its waits stay; the page then says `driver-off`.

When an answer can't be stored (a full disk, for example), nothing of it is kept, and the driver is asked again after 1, 2, 5, then every 15 minutes, so that it isn't asked without end. The page says `unknown` and the source isn't `ok` until storing works again. The log holds a code, never what was being stored.

**Why nothing disappears when the router is silent.** Only a complete answer can make a device or network count as gone. A failed reading changes nothing but the age, and a partial one only adds and updates. A device's missing time grows with each complete answer without it, by at most one hour, so a source that was silent for a week adds hardly anything. When more than half of at least five rows would go at once, the answer is taken as partial until a complete answer at least an hour later still says so. Rows that are new or back since then don't count for the half.

A value the source didn't give never replaces a known one: whether a device is a guest, what a network is for, and a device's last address (unless another device has that address now). The same holds for when a device was last seen: when it goes offline and the source gives no time, it is the time of the last answer that said it was online.

**Another console.** When a driver's source suddenly is a different one (a replaced or reset console, a wrong address), nothing of its answers is stored and nothing goes. A person can take the new one over; its next complete answer then counts at once.

**Read now** reads the driver within a few seconds. After a changed certificate it can't, and says so: that takes a change in the driver. When only some parts wait for that, the others are read.

A driver calls `self.networks.driver.changed({ id })` when its key, its address or its accepted certificate has changed. Only the package that registered the id may.

## Writing a driver

A driver is its own extension package that reads one network system (a router's controller, an overlay network) and answers in one shared form. `networks` calls it; it never calls a system itself. The example below is a driver called `acme`.

### Files

```text
digby-ext-networks-driver-acme/
  package.json
  rummage.manifest.mjs
  src/api/networks/driver/acme/
    acme.mjs            activate: registers; deactivate: removes
    capabilities.mjs    what this driver can read and write
    report.mjs          the readings
    plan.mjs            only for a driver that writes, with apply.mjs and check.mjs
```

`package.json` names the entry file under `exports["./api"]`. Without it the package's `src/api` folder isn't found and nothing is mounted:

```json
{
	"main": "./src/api/networks/driver/acme/acme.mjs",
	"exports": {
		".": "./src/api/networks/driver/acme/acme.mjs",
		"./api": "./src/api/networks/driver/acme/acme.mjs",
		"./package.json": "./package.json"
	}
}
```

### Manifest

```js
export default {
	protocol: { version: "1.0" },
	i18n: { prefix: "acme" },
	requires: ["@cldmv/digby-ext-networks"],
	// The ids this package may register.
	provides: { "networks.driver": ["acme"] },
	// Who may call each leaf that is handed over. The path starts with "/".
	callers: {
		"/networks.driver.acme.capabilities": ["@cldmv/digby-ext-networks"],
		"/networks.driver.acme.report": ["@cldmv/digby-ext-networks"]
	}
};
```

A driver that writes adds `plan`, `apply` and `check` to `callers` as well.

### Registering

```js
import { self } from "@cldmv/rummage/runtime";

let off = null;

export function activate() {
	off = self.networks.driver.register({
		id: "acme",
		kind: "lan", // or "overlay"
		title: "Acme",
		leaves: { capabilities: "networks.driver.acme.capabilities", report: "networks.driver.acme.report" }
	});
}

export function deactivate() {
	off?.();
}
```

- The id is lower-case letters, digits and hyphens, and not `register`, `list` or `changed`. A path has no hyphens: the leaves in a folder `acme-two` are at `networks.driver.acmeTwo`, in `leaves` and in `callers`.
- `capabilities` and `report` are required. `plan`, `apply` and `check` come together or not at all; without them the driver is read-only.
- Hand over the api paths of your own leaves, not functions. Unknown keys are refused.

### `capabilities`

Answers from what the driver already knows; it asks its source nothing.

Every leaf answers plain data: objects, arrays, text, numbers, booleans and `null`. `networks` keeps a copy; an answer that can't be copied (a function in it, a class instance as the answer) has the reason `shape`.

`networks` waits 5 seconds for `capabilities`, 2 minutes for `report` and 1 minute for `plan`, `apply` and `check`. After that the call counts as `driver-error` and a late answer is thrown away, so a driver keeps its whole call shorter than that, not just each request: it ends `report` after 100 seconds and `plan`, `apply` and `check` after 45, and answers with what it has, or `unreachable`. After a limit the old call may still be running when the next one comes, so a driver doesn't hand a running report to a second call.

```js
{
	version: "9.4.0", // or null
	reads: { networks: { state: "ready" }, devices: { state: "limited", reason: "offline-needs-login" } },
	writes: { "network.dns.set": { state: "off", reason: "switched-off" } }
}
```

`reads` has `networks`, `devices`, `fixed` (can a device row tell a fixed address), `routes` and `dns`. `writes` has `network.dns.set`, `address.fixed.set`, `address.fixed.clear`, `dns.forward.set`, `dns.forward.remove`, `dns.upstream.set`, `dns.split.set`, `dns.split.remove`, `route.advertise`, `route.approve`, `policy.grant.set` and `policy.grant.remove`. A state is `ready`, `limited`, `off` or `none`. Anything not listed is `none`.

### `report`

It is handed `{ parts }`, the parts wanted out of `networks`, `devices`, `routes` and `dns`, and answers:

```js
{
	source: { id: "the system's own id" }, // { id: null } when the driver can't tell
	parts: {
		networks: { state: "complete", rows: [] },
		devices: { state: "failed", reason: "rate-limited", retry: { after: 30 } }
	}
}
```

A part is `complete`, `partial` or `failed`. `partial` and `failed` carry a reason; `failed` carries no rows. `retry.after` is whole seconds, 1 to 86400. Each row has an `id` as text that stays the same from one reading to the next. Times are ISO text, `lease` is seconds, a value that isn't known is `null` and a list that isn't known is empty. Fields that aren't listed here are dropped.

There are limits. A text longer than 1024 characters, or a time that isn't ISO text, counts as not known. An id longer than 256 characters counts as no id, so its row is dropped and the part is `partial`. Of a list in a row the first 256 entries are used. A part with more than 10,000 rows has failed with `shape`.

| part | fields besides `id` |
|---|---|
| `networks` | `name`, `vlan`, `purpose` (`home`, `guest`, `other`), `ranges[]`, `gateway`, `dhcp { enabled, range { from, to }, lease }`, `dns { servers[], automatic, domain }` |
| `devices` | `mac`, `guest`, `name { given, reported, full }`, `shared`, `online`, `seen`, `tags[]`, `addresses[] { value, network, fixed }`, `hints { addresses[] }` |
| `routes` | `range`, `device`, `advertised`, `approved` |
| `dns`, `kind: "forward"` | `domain`, `to`, `enabled` |
| `dns`, `kind: "split"` | `domain`, `to[]` |
| `dns`, `kind: "settings"` (one row, id `settings`) | `upstream { servers[] }`, `override`, `magic`, `search[]` |

### Reason codes

Only these are kept; anything else becomes `unknown`. A driver never puts its own text in a reason.

| code | meaning | what Digby does |
|---|---|---|
| `unreachable` | the system can't be reached | tries again after 1, 2, 5, then every 15 minutes |
| `refused-key` | it refused the key or login | tries once an hour |
| `certificate-changed` | its certificate is not the one accepted before | stops until the driver says it has changed |
| `rate-limited` | it asked for fewer requests | waits `retry.after`, else 5 minutes |
| `right-missing` | the key lacks a right that is needed | tries that part once an hour |
| `shape` | the answer has a form the driver doesn't know | tries that part after 1, 2, 5, then every 15 minutes |
| `detail-failed` | a follow-up request for details failed | uses what came |
| `rows-dropped` | some rows couldn't be used | uses what came |
| `needs-login` | a login is needed for this | tries that part once an hour |
| `offline-needs-login` | offline devices are only visible with a login | tries that part once an hour |
| `switched-off` | it is switched off | tries that part once an hour |
| `version-too-old` | the system's version is too old | tries that part once an hour |
| `not-configured` | the driver isn't set up yet | waits until the driver registers or says it has changed, or **Read now** |
| `driver-error` | the driver threw or didn't answer in time (set by `networks`) | tries again after 1, 2, 5, then every 15 minutes |
| `driver-off` | the driver isn't there (set by `networks`) | waits until the driver registers or says it has changed, or **Read now** |

### Running the suite

Each driver's tests run the same suite over a made-up source:

```js
await describeConformance({ describe, it, expect }, t, "@cldmv/digby-ext-networks", "acme", makeDriver, { plan: { /* one plan argument */ } });
```

`t` is a composed test host. `makeDriver()` answers a fresh `{ ask(leaf, args), sent(), asked(), secrets, fail(how, opts) }`:

- `ask` calls one of the driver's leaves.
- `asked()` counts every request the source received, `sent()` the ones that change something.
- `secrets` are the texts that must never show up in an answer or an error.
- `fail(how)` makes the source fail: `unreachable`, `refused-key` or `shape`. `fail("shape", { part: "devices" })` breaks one part only. It answers `false` when the fixture can't do that, and the case is shown as skipped.

A driver without `plan` leaves the `plan` option out, and that case is skipped.

The cases run inside the test host's probe extension, which may not call a driver's leaves. `ask` (and a fixture leaf) have to call them from outside it:

```js
import { AsyncResource } from "node:async_hooks";

// At the top of the test file, before the host is composed.
const outside = AsyncResource.bind((fn) => fn());

const ask = (leaf, args) => outside(() => t.api.networks.driver.acme[leaf](args));
```

## Public API

What `context.extensions.get("networks")` returns. Document each method.

## Commands

`manifest.contributes.commands` — list each id + what it does.

## Contributes

Views (with target slots), settings, action types, source types.

## Settings

`manifest.settings` — id, type, default, what it controls.

## Notes / gotchas

Anything non-obvious.
