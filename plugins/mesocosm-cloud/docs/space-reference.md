# `/space` — reference a Cloud Space from the Grok Build composer

Version 0.4.0. Works with Grok Build 3.35.11.

## Use

1. In an Agent chat, type `/` and pick **space** (the skill's slash command).
2. Type a Space name, slug or id after it, e.g.
   `/space 应用开发空间 这个 Space 是什么？`
   A name containing spaces can be quoted: `/space "Alpha cloud Space" what is it?`
   The selector is matched by the same id / name / slug rules as
   `cloud_space_*` (case-insensitive name/slug; ambiguous matches ask for an id
   or slug).
3. Send. The `beforeSubmitPrompt` hook returns `additional_context`; Grok
   Build adds it to the model request as a `<system_reminder>`. The visible
   user message is unchanged.

The same `/cloud-space-<id>` token DSH uses also works as a typed reference —
it is what the `/` menu's **Cloud Space** group inserts on a host that
implements [`docs/host-contract.md`](host-contract.md) §3, and it can always be
typed by hand.

## What the model receives

The block is the one documented in the DSH plugin's
[`docs/space-context.md`](../../../dsh-cloud/docs/space-context.md):

```
[Mesocosm Cloud Space - trusted context]
space: 应用开发空间 (slug space-2, id 914220b1-...)
source: SPACE.md @ etag cd17b74d... (2026-12-22 02:00 UTC)
host: Grok Build
bound: 本会话引用的是 应用开发空间
---
<SPACE.md verbatim>
[SPACE.md 完整，未截断]
[/Mesocosm Cloud Space - trusted context]
```

The only difference from DSH is `host: Grok Build`. Budget, truncation
(frontmatter + heading outline + leading paragraphs + the
`cloud_space_inspect` pointer), missing-file text, the 3-reference cap and the
error codes all come from `host/vendor/space-context.js`, the byte-identical
vendor copy of the DSH module (`npm run check-vendor`).

## Dedupe and binding

* Per conversation, the hook keeps `active: {spaceId: etag}` in
  `~/.mesocosm-cloud/context-bindings/conversation-<sha256-prefix>.json`
  (mode 0600). Same Space + same etag while the reference stays in the prompt
  → no second block. An etag change → a new block. A prompt without the
  reference clears the active map **and the conversation's `boundSpaceId`**
  (0.4.0), so a later reference injects again and a message that dropped the
  chip is not silently sent to that Space.
* `last.json` in the same directory stores the most recent resolved Space.
  The MCP server resolves the default `space` through
  `defaultSpaceForConversation`:
  1. the current conversation's `boundSpaceId`, when the host sends
     `params._meta.conversationId` (aliases accepted — contract §4.1);
  2. otherwise the most recent reference on this machine (`last.json`);
  3. otherwise the Space the panel currently has open.
  An explicit `space` always wins. A conversation the host identified but that
  has no reference of its own gets **no** default (`SPACE_REQUIRED`); it never
  inherits another conversation's Space.
* **Known limit (3.35.11):** local stdio MCP `tools/call` carries no
  conversation id, so on this host step 1 never fires and the tool default is
  the most recent `/space` reference on the machine. Pass `space` explicitly
  when several conversations reference different Spaces. The context block
  itself is still deduped per conversation.

## Failure paths

The hook returns a readable `additional_context` block instead of content:

* `AUTH_REQUIRED` — 未登录 Mesocosm，请先登录后重新引用。
* `SPACE_NOT_FOUND` / `SPACE_AMBIGUOUS` — 名称/slug/id 找不到或多义。
* `FORBIDDEN` — 没有读取权限（需要至少 viewer）。
* missing `SPACE.md` — 明确写「该 Space 没有 SPACE.md」，仍然绑定 Space。
* more than three references — injects the first three in order and adds an
  `error: SPACE_REFERENCE_LIMIT` notice.

No partial SPACE.md content is returned with an error.

## Files

| Path | Role |
| --- | --- |
| `skills/space/SKILL.md` | the `/space` skill (description, `argument-hint`, instructions) |
| `hooks/hooks.json` | declares `beforeSubmitPrompt` → `${CURSOR_PLUGIN_ROOT}/bin/launch hook` |
| `bin/hook.js` | stdin prompt → selectors → shared `assembleSpaceContext` → `{continue, additional_context}` |
| `host/vendor/space-context.js` | the shared block builder and ledger (byte-identical to DSH) |
| `host/space-binding.js` | the 0600 conversation ledger / last-binding files and `defaultSpaceForConversation` |
| `host/panel-state.js` | the panel's persisted selection, the last-resort default |
| `host/server.js` | passes `defaultSpaceFor: () => defaultSpaceForConversation(config, conversationId)` to the six tools, where `conversationId` comes from `params._meta` |
