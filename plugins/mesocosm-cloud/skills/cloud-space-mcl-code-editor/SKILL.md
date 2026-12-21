---
name: cloud-space-mcl-code-editor
description: "Use this skill when adding, modifying, or debugging a hosted Mesocosm Cloud Space's MCL pages or MCS services through the cloud_space_* tools: page layout and interaction, multi-page routing, `db` and `self.data`, hosted runtime boundaries, cloud file reads/edits, compile and invoke verification."
whenToUse: "Use for any request that edits cloud Space code, creates a cloud Space with pages, or diagnoses why a hosted page/service fails. Not for local Spaces (use mcl-mcs-code-editor with the mcl_* tools)."
disable-model-invocation: false
---

# Cloud Space MCL MCS Code Editor

`mcl` is one Space page (view + style + script); `mcs` is the shared service layer. This file is the working framework for the **hosted** Mesocosm Cloud runtime: where code lives, how to write it, what silently breaks, and how to verify. Detailed contracts live in `references/` — one file per scenario, each with an `In this file` section map. Read only the scenario you need.

Paths such as `references/pages.md` resolve against this skill's base directory (the `resourceBase` returned by the skill loader). Open them with the host's file-read tool; treat everything under this skill directory as read-only — edit Space files, never the skill. The cloud tool schemas are the authority for arguments and return shapes; this file only names which tool to reach for.

## What you are editing

```text
SPACE.md                # frontmatter: name, description; optional runtime / event_dispatch
main.mcl                # entry page -> /
main.mcs                # service methods shared by every page (optional)
sub_pages/kb.mcl        # -> /sub_pages/kb
sub_pages/kb/detail.mcl # -> /sub_pages/kb/detail
assets/                 # resources; never routed
```

- A page is a file; its route is the relative path minus `.mcl`. There is no route table and no `index.mcl`.
- `<view>`, `<style>`, and `<script>` appear once each per page file, with 4-space indentation.
- Page state and page methods belong to that page; `main.mcs` is shared by every page.
- `SPACE.md` `runtime:` is `strict` (new Spaces), `compat` (default), or `legacy`. Write code that also runs under `strict`.
- `SPACE.md` is recommended: frontmatter `name` / `description`, and its body is injected as Space context. Nothing parses a page map from it — the file tree is the route source.
- A Space is valid without `main.mcs` or `sub_pages/`; a missing source reads as empty. Data lives in the hosted store (`self.data` / `db`); there is no `data.json` to edit.
- There is no local checkout, host path, or `data.json`: the cloud Space is a versioned file tree reached only through `cloud_space_*`. A local `mcl_*` tool cannot act on it.

## Minimal page

`main.mcl`

```mcl
<view>
[header]
    {
        "layout": {"direction": "row", "justify": "between", "align": "center"}
    }
    [text]
        {
            "text": "Tasks"
        }
    [button]
        {
            "id": "refresh_btn",
            "text": "Refresh",
            "onClick": "refresh"
        }

[task_table]
    {
        "id": "task_table",
        "columns": [
            {"key": "title", "label": "Task"},
            {"key": "status", "label": "Status"}
        ],
        "rows": "$tasks",
        "row_key": "id",
        "empty_text": "No tasks yet"
    }
</view>

<script>
state:
    tasks: []

def init:
    @flow:
        self.refresh()

def refresh:
    @desc: "Reload the task list"
    @flow:
        result = await mcs.list_tasks()
        self.tasks = result["tasks"]
</script>
```

`main.mcs`

```mcs
def list_tasks:
    @desc: "List the newest tasks"
    @return:
        tasks(List): "Task rows"
    @flow:
        page = db.query(
            "tasks",
            fields=["id", "title", "status"],
            order=[("updated_at", "desc")],
            limit=50
        )
        return {"tasks": list(page)}
```

## Editing, searching, viewing

The source of truth is the cloud file tree; there is no local checkout to `read`/`edit`. Use these tools for code work — their schemas carry the arguments and return shapes:

- **Search:** `cloud_space_inspect` `action: "grep"` finds a file, route, handler, component id or text.
- **Read:** `cloud_space_inspect` `action: "read"` returns the current numbered source and its `etag`.
- **View:** `cloud_space_inspect` `action: "render"` shows the page as plain text after `init` with all styles stripped — headings, buttons, inputs, conditions, loops, open dialogs.
- **Edit:** `cloud_space_write` `action: "edit"` changes existing code by anchor; `action: "write"` creates or fully replaces a file; `action: "delete"` removes one file.
- **Check:** `cloud_space_compile` compiles a stored or inline source and reads whole-tree diagnostics; `cloud_space_invoke` runs a service method or page action; `cloud_space_list` / `cloud_space_create` manage Spaces.

- **Copy the anchor from a fresh read.** `old_string` must match the stored file exactly, including indentation.
- **One match, or say `replace_all`.** Add surrounding lines to make an anchor unique, or replace every occurrence on purpose.
- **Batch related edits in one call** with `edits: [...]`; a failing later edit leaves the cloud file untouched.
- **Pass `expected_etag` from the read** when another writer may exist; a mismatch means re-read and redo, never force it.
- **Keep `verify` on** for `.mcl`/`.mcs`: the write compiles itself and returns `verify.diagnostics`; fix errors before invoking.
- **Never mix local and cloud tools.** `mcl_compile` cannot compile a hosted Space, and a cloud id is not a local Space path.

## Workflow

1. **Locate the target.** The `space` argument takes an id, display name or slug; call `cloud_space_list` when the id is unknown, and `cloud_space_create` for a new Space.
2. **Map the page before editing it.** `cloud_space_inspect` with `targets: ["mcl", "mcs", "files"]` lists pages, routes, page and service methods, diagnostics and the file manifest; `action: "grep"` locates a handler or component, `action: "read"` returns the exact current text and `etag` of the file you will change. `action: "render"` shows what the page actually renders, without source.
3. **Choose the data shape.** Small configuration and derived values: page state or `self.data` roots. Records and lists: `db`. Details in `references/services-and-data.md`.
4. **Write the page.** Structure and layout in `<view>`, visuals in `<style>`, behavior in `<script>`. Copy the property-block indentation exactly.
5. **Write the service.** `main.mcs` methods with `@desc` / `@input` / `@return` / `@flow`. Page and service names must not collide.
6. **Land and verify.** Edited `.mcl`/`.mcs` files are compiled by the write and return `verify.diagnostics`; for a multi-file change or an inline check run `cloud_space_compile` on every edited file, fix every diagnostic, then `cloud_space_invoke` the changed entry point once with real arguments.

## Hard rules

Each of these has silently produced a broken page. The linked file explains it.

1. A multi-line property block starts on the line **after** its component, indented one level deeper, and **before any children**; written after a child, it attaches to the child. → `references/pages.md`
2. Give every event-bound component, and anything read with `self.get_view_component(...)`, an explicit `id`. → `references/pages.md`
3. Style selectors are only `[component]`, `{"class":"x"}`, `{"id":"x"}`; pseudo-classes go **after** the selector (`[button]:hover`). `[class: x]` declares a component named `class: x`, not a class. → `references/pages.md`
4. No `@media`, `@supports`, `@keyframes`, or `@import`; the line is swallowed into the previous rule. Adapt with `layout`, `wrap`, `minmax()`, `max-width`. → `references/pages.md`
5. Put visual structure in the closed `"layout"` block; an unknown key emits `MCL-LAYOUT-001` and is dropped. → `references/pages.md`
6. Page methods and service methods are separate namespaces: `self.foo()` stays in the page, `mcs.foo()` calls the service. Cross-namespace calls are errors; a same-name pair is a warning — rename one. → `references/services-and-data.md`
7. Every bound event handler must exist (`MCL-RUNTIME-001`), or the page fails at runtime. → `references/pages.md`
8. Inputs are read with `self.get_view_component("id").input_context`; `model` two-way binding does not exist. → `references/forms-and-actions.md`
9. Composite components (`table`, `dialog`, `menu`, `popover`, `pagination` → `references/data-views.md`; `tab_view` → `references/pages.md`) are controlled by page state: bind `active` / `open` / `selected` / `page` / `sort_by` to `$state` and write the new value back. → `references/data-views.md`
10. Write persistent data per root: `self.data["key"] = value`. `self.data = {...}` replaces the whole document and deletes omitted roots. → `references/services-and-data.md`
11. `db.query` pages with `cursor`, projects with `fields`, and updates with `expected_version`; `CONFLICT` is a business outcome to catch. → `references/services-and-data.md`
12. Methods stay inside the structured subset (no classes, decorators, nested functions, `match`, `yield`); imports are `uuid/json/datetime/math/re`; host access goes through capability ports. → `references/services-and-data.md`
13. `{when}` evaluates only truthiness, `==`, `!=`, `not`, `and`, `or`. A comparison like `self.count > 0` is parsed as a path and returns `false` silently — compute a boolean field in a page method and bind that. → `references/pages.md`
14. The hosted runtime has `data`, `files` (Space workspace), `urls` and `documents`; no `http`, `env`, `tasks`, `skill`, `mcp`, `browser` or `shell` (`http.get_json`, `execute_skill`, `call_mcp` compile and fail with `CAPABILITY_NOT_AVAILABLE`). `agent_session` is **conditional**: a first-party logged-in Web session can call `trigger_agent_session` for a same-account online DSH client that accepts Web tasks; OAuth MCP/grant calls still get `CAPABILITY_NOT_AVAILABLE`. → `references/services-and-data.md`
15. Cloud `compat`/`legacy` default to `bubble` event dispatch: a button inside a clickable card fires the button **and** the card. Put mutating actions in a detail dialog, not inside a card that has `onClick`. → `references/pages.md`
16. Cloud Agent triggers also return immediately: after a successful `trigger_agent_session`, `model_id` and `assistant_message` are empty and the page polls `agent_session_state(session_id=...)` until `status` leaves `running`; an unknown `session_id` never creates a new session and a busy session answers `session_busy`. Do not invent a cloud `model_id`: the DSH Host uses its own default model. There is still no Agent-facing schedule tool for hosted Spaces; periodic page refresh is a `poll` block. → `references/services-and-data.md`

## Reference Index

Do not read front to back. Pick the one scenario that matches the request, open its `In this file` list, and read only that section. Open a second file only when the task genuinely crosses a boundary.

| File | Read when | Sections |
| :--- | :--- | :--- |
| `references/pages.md` | Creating or changing a page: layout, styling, routes, `init`, first paint, in-page refresh, cloud event dispatch | Page file & routes · View & layout · Events & dispatch · Style · Page script · First paint · Media & actions · Polling |
| `references/forms-and-actions.md` | Search boxes, forms, validation, upload, submit, button feedback | Inputs & `input_context` · Form field & rules · Upload · Actions · Notice · Event payloads · Submit flow |
| `references/data-views.md` | Lists and tables, sorting/paging, detail dialogs, menus, charts | Table · Lists · Pagination · Empty/loading · Charts · Dialog/menu/popover/tooltip · Badge/progress · Events · Complete example |
| `references/services-and-data.md` | Writing MCS methods, saving/querying data, hosted runtime boundaries, files port, errors | Service methods · Structured subset & budgets · Namespaces · `self.data` · `db` · Hosted boundaries · Capability ports · Errors & verification · Complete examples |
| `references/troubleshooting.md` | Compile errors, unstyled page, dead button, data not saved, runtime exception, wrong render | Where errors surface · Triage · Codes by family · Silent traps · Runtime limits · Reproduce |

Cloud has no `agent-sessions.md` or `scheduled-tasks.md` reference. DSH Agent sessions are conditionally usable via the DSH plugin (see `references/services-and-data.md` → Hosted boundaries); scheduled tasks remain unavailable in hosted code.

## Component → Document

| Component | Read |
| :--- | :--- |
| `table`, `pagination` | `references/data-views.md` |
| `chart` | `references/data-views.md` → Charts |
| `dialog`, `menu` / `dropdown`, `popover`, `tooltip`, `badge`, `avatar`, `progress` | `references/data-views.md` |
| `input`, `textarea`, `select`, `radio`, `checkbox`, `time_select`, `upload`, `form_field` | `references/forms-and-actions.md` |
| `button`, `download`, `notice` | `references/forms-and-actions.md` |
| `link_button`, `tab_view`, `img`, `video`, `svg`, `markdown` | `references/pages.md` |
| Anything else (universal `div`), including `modal`, `tabs`, `tab_item`, `toast` | `references/pages.md` → View & layout |

Unknown names are universal components, not built-ins. Never invent a component name.

## Verification Loop

1. Write through `cloud_space_write` (`action: "edit"` for an existing file, `action: "write"` to create or fully replace); read its `verify` block first.
2. For **every** edited file — and always after a multi-file change or `verify: false` — run `cloud_space_compile` with `path` (or inline `source` before writing). A sub-page compile checks that page only; compiling `main.mcl` checks the entry page.
3. Fix **every** diagnostic, including warnings; `MCS-FLOW-*` is informational in `compat` mode unless the Space is `strict` — judge by the `diagnostics` array and do not "fix" working code just to silence it.
4. `cloud_space_invoke` the changed method or action once with realistic `args` (`route` for a sub-page) and check the returned shape and `statePatch`. `action: "render"` shows the page as plain text after `init`; it is a snapshot, not a click test.
5. Finish multi-file edits with `cloud_space_compile` `action: "diagnostics"` (no `snapshotId`) to catch cross-page problems such as a name collision, and re-check pages and internal links after deleting or renaming a page.
6. For a `db`-writing method, invoke it once against a Space where that is acceptable, and confirm `dataPatch` / `dataVersion` changed as expected.

Never report "done" on the strength of a successful write or a clean compile alone: compile proves syntax, an invoke proves the method.

## Guidelines

- **Specifications first**: write from this skill and the page you are changing, not from the SDK. Read the SDK only for an uncovered feature or a concrete failure.
- **One page per pass**: keep changes reviewable; do not restyle several pages at once.
- **Separate scopes**: `mcl` cannot read MCS locals; MCS cannot read page state except the roots it receives. Cooperate through `mcs.*` calls or persistent data.
- **Keep `self.data` small**; collections belong in `db`.
- **Permissive inputs**: declare types; add `Length` / `Range` / `Enum` constraints only when asked.
- **Output replaceable code**: a complete method, module, or file — no pseudocode, no "add this line" fragments.
- **Never claim success** from reading code; a clean compile plus one real invocation is the bar.
- **Do not invent availability**: if the user asks for something the hosted runtime cannot do (outbound HTTP, MCP, agent sessions, cron), say so and propose an in-page or data-driven alternative.
