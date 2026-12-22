---
name: mesocosm-cloud
description: "Use when the user asks to look something up, record something, or run a method in Mesocosm (云端 Space / Mesocosm 笔记 / 任务 / 数据) from Grok Build: resolves the Space, reads or writes it with the cloud_space_* tools, and explains quota, role and sign-in limits. Not for local Spaces or local files."
whenToUse: "Any Mesocosm request that is not MCL/MCS page authoring: 'check my notes in Mesocosm', 'record this in the task board', 'run the weekly report method', 'which Spaces do I have'. For page/service code editing use cloud-space-mcl-code-editor instead."
---

# Mesocosm Cloud Space (Grok Build plugin)

This plugin's bundled MCP server registers six model-facing tools. Nothing
else is available in this session — the local `mcl_*` toolset is a different
product surface and cannot touch a hosted Cloud Space.

The server also declares one plugin-internal tool, `cloud_space_panel`, which
the Cloud Space panel UI calls to read its state and to open or clear a Space.
Do not call it from a turn: it changes only local panel state, and a normal
`cloud_space_*` call already picks the panel's Space as its default.

| Tool | Actions |
| :--- | :--- |
| `cloud_space_list` | No arguments. `id / name / slug / description / status / runtime_mode / data_version / updated_at / role`, plus `limits` and an optional `entitlement_notice`. Start here when the Space id is unknown. |
| `cloud_space_create` | `name` (required, ≤120 chars), `description`, `slug`, `templateId`, `files`, `data`, `runtimeMode`, `idempotencyKey`. Only call it when the user explicitly wants a **new** Space; `QUOTA_EXHAUSTED` means nothing was created. |
| `cloud_space_inspect` | `action`: `inspect` (default), `render`, `read`, `grep`. `targets` = `mcl`/`mcs`/`data`/`files`, `mode` = `ACCESS`/`DEVELOPMENT`, `route`, `dataQuery`, `path`, `pattern`. Read-only. |
| `cloud_space_write` | `action`: `edit` (default), `write`, `delete`; `path` + `old_string`/`new_string` or `edits[]`; `expected_etag`; `verify`. The only write path. |
| `cloud_space_invoke` | `method` (required; `self.<name>` always means the page method), `args`, `route`, `state`, `kind` = `auto`/`mcs`/`page`, `idempotencyKey`. May change data. |
| `cloud_space_compile` | `action`: `compile` (default) or `diagnostics`; `language`, `source` or `path`, `snapshotId`. Never writes. |

## The normal chain

1. `cloud_space_list` — resolve the Space by id, display name or slug.
2. `cloud_space_inspect` with `targets: ["mcl","mcs","data"]`, `mode: "ACCESS"` — read the pages, the callable methods, the data roots/collections and the diagnostics.
3. `cloud_space_invoke` — call the method the user asked for. Read the result, then explain it in the user's language.
4. Only when source must change: `cloud_space_inspect` `action: "read"` for the file and its `etag` → `cloud_space_write` `action: "edit"` with `expected_etag` → read `verify.diagnostics` (the write already compiled the file) → `cloud_space_invoke` to prove the behaviour.

`cloud_space_create` is a deliberate, user-requested step — never a way to "try something out".

## Sign-in, role, quota

- The account signs in **once, locally**: `node <plugin>/bin/mesocosm-cloud.js login`. Credentials stay in the macOS Keychain (or a 0600 file); the tools, this skill and the Space card never hold a token.
- `AUTH_REQUIRED` → the user is signed out or the session expired: ask them to run the login command, then retry. Do not retry in a loop.
- `INSUFFICIENT_ROLE` / `METHOD_NOT_ALLOWED` / read-only Space → the account may read but not write. Say so plainly; do not attempt a different write path.
- `QUOTA_EXHAUSTED` carries `limit`, `used` and `tier`: report the numbers and offer to delete a Space or upgrade; nothing was created.
- `SPACE_AMBIGUOUS` lists the matching Spaces — ask which one. `SPACE_NOT_FOUND` lists what the account can see.

## Extraction and precision

- `cloud_space_inspect` `action: "render"` returns the page as **plain text** (headings, buttons, inputs, conditions, loops, open dialogs) — no colours, no layout, no screenshots. Use it to answer "what does this page show right now"; open the Space in Mesocosm for the visual page.
- `action: "read"` returns `N→`-prefixed lines: those numbers are for citing only and are not in the file. Always read before editing, and prefer an anchor edit over a whole-file rewrite.
- Before quoting a record, call `action: "inspect"` with `dataQuery: {collection, where, fields, order, limit}` (or `{root, path}`) instead of reading the whole collection.
- Cite files as `path:line`; do not paste service tokens, cookies or any account secret that a method might echo.

## Boundaries worth saying out loud

- A write changes a hosted Space for everyone with access. Reads are safe; writes are not, and they are never retried automatically by the host.
- A method form marked `write` in the Space card requires the user's confirmation. When you call a write method yourself, say what it will change first.
- There is no offline mode and no local mirror: if the cloud API is unreachable, report the failure and stop.
