# Known limitations

Scope of this version, in the order a user meets them.

## Host (Grok Build 3.35.11)

- **The card is inline only.** The host advertises
  `availableDisplayModes: ["inline"]` and answers every
  `ui/request-display-mode` with `inline`, so the full-screen button is hidden.
  A build that advertises `fullscreen` makes the button appear — no plugin
  change is needed.
- **“Continue in chat” is hidden.** `hostCapabilities` does not include
  `message`, although the host implements `ui/message`. The card shows the
  button only when the capability is advertised; the text result and the
  ordinary agent turn remain the path.
- **No `ui/message` / `open-link` fallback in a headless host.** If a host does
  not render MCP Apps at all, the tools still return the complete text result
  and the card is simply not mounted. Nothing breaks; the visual layer is
  additive.
- **The view may not receive `_meta`.** Some builds forward only the parsed tool
  result. The card handles both; the UI projection is therefore duplicated
  logic (server `host/ui-envelope.js`, card `adaptPluginPayload`). The card
  harness runs both paths so they cannot drift silently.
- **Cards are per tool call.** There is no persistent Space panel; every
  `inspect`/`invoke` result carries its own card, and state (open method, loaded
  records) is not preserved between calls.
- **Result size.** The host warns above 1 MiB and caps at 4 MiB per tool result.
  `cloud_space_inspect` truncates source at 120k characters and grep caps at 120
  files / 6 MiB, so this is reachable only by asking for very large data
  queries.

## Plugin

- **No account-level agent trigger.** A Cloud Space cannot start a Grok Build
  session the way it can start a DSH session (`trigger_agent_session` +
  plugin-level `agent_client` + claim/lease). A stdio MCP server has no host API
  to create or resume a host session, no stable client identity to register, and
  no permission model for “run a turn in the background”. This version does not
  fake an accepted task: the agent receives the request inside the user's
  conversation instead. What a future version needs:
  1. a host API to create/resume a session from an out-of-process client
     (headless CLI, ACP or SDK) with a documented permission mode;
  2. a plugin-scoped identity the host can attest, so the cloud can verify the
     caller without a per-Space connection;
  3. a workspace/preset hand-off that does not leak local paths.
  Until all three exist, the honest degradation is “in-conversation trigger +
  six tools”, which is what ships.
- **One account per machine.** The credential store holds one Mesocosm session;
  `login` replaces it. Switching accounts means `logout` then `login`. There is
  no multi-account UI, and the card shows only the current account.
- **Sign-in is a terminal step.** The background server cannot prompt, so an
  unsigned user sees `AUTH_REQUIRED` and a command to run. A future host that
  offers an out-of-band auth channel could replace this.
- **Keychain prompts.** The Keychain item is created by `security` under the
  user's login session; if the host process lacks access, the tools fail with a
  clear message and `MESOCOSM_CLOUD_STORE=file` is the fallback.
- **No offline mode and no local mirror.** Every read hits the cloud API. A
  network failure surfaces as `UPSTREAM_UNAVAILABLE`; nothing is cached.
- **`render` needs the optional SDK.** The `render` action boots
  `@mcl/browser-renderer` under jsdom when it can find them; otherwise it
  answers `render.available=false` and the caller uses the IR/source. This
  package does not ship those dependencies.
- **The card is a UI affordance, not an approval gate.** A model-initiated
  write is governed by the account role and Space permission. The confirmation
  dialog protects a human clicking in the card; it is not a security boundary.
- **Writes are never retried by the plugin.** A timeout may still have taken
  effect (`WORKER_TIMEOUT`); the card says so and asks the user to check before
  retrying with the same idempotency key.
- **The `mcl_*` tool surface of `https://mcp.mesocosm.im/mcp` is separate.**
  This plugin does not register or alias it. Adding the remote server by hand
  gives a different, OAuth-based surface; do not mix the two in one prompt
  without saying which Space each tool touches.

## Not attempted

- No Grok Build private extension API, no Cursor `.vsix`, no plugin-owned
  permission model.
- No attempt to render full MCL pages inside the card; the real page is a link
  to the Space in Mesocosm.
- No marketplace publication or signed artifact in this change — the package is
  a plain directory with `package.json` `files` metadata for a future npm/tarball
  release.
