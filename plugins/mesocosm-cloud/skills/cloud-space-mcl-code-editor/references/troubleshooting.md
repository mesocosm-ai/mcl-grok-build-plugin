# Troubleshooting: Compile Errors, Silent Traps, Runtime Limits

Where the hosted runtime reports problems, how to read each diagnostic family, and the silent traps
that produce a page which compiles but misbehaves. Use the scenario references for the correct syntax;
this file is the triage map.

**Read when:** a compile reports codes, the page renders but looks wrong, a button does nothing, data
does not save, or an invocation fails at runtime.
**Do not read when:** writing new code — follow the scenario references instead.

**In this file:** Where errors surface · Triage · Codes by family · Silent traps · Runtime limits ·
Reproduce

## Where errors surface

A hosted Space has three report surfaces; do not confuse them.

| Surface | What it tells you | How to read it |
| :--- | :--- | :--- |
| Compile diagnostics | MCL/MCS syntax, component contracts, style selectors, routes, flow subset | `cloud_space_compile` (file or inline source) and the `verify.diagnostics` block returned by `cloud_space_write`; whole-tree view with `action: "diagnostics"` |
| Invocation result | The called method ran, threw, or returned data | `cloud_space_invoke`: a raised error fails the call; expected outcomes come back in the return data |
| Plain render | What the page actually shows after `init`, styles stripped | `cloud_space_inspect` `action: "render"` — headings, buttons, inputs, conditions, loops, open dialogs; a failed `init` is reported in the render result; charts come back as text lines |

Each compile diagnostic carries a `code`, `severity`, `message` and a line range in the compiled file.
Fan-out items from one cause (`MCL-COMP-003` followed by `MCL-COMP-004`) are fixed together.

## Triage

1. **Compile first.** Fix every warning/error in the file you changed before touching runtime behaviour.
2. **Then invoke.** Call the changed MCS method with realistic `args`; a page action needs `route` and,
   when the handler reads it, `state`.
3. **Then look at the view.** `action: "render"` before and after an edit: compare the plain text. A
   condition that silently renders nothing is almost always a `{when}` comparison.
4. **Do not silence information.** `MCS-FLOW-*` and `PAGE_IN_RESERVED_DIR` are expected on older code;
   a warning or error is not.
5. **Reproduce minimally.** Reduce to the one component or one method that misbehaves, inline-compile it
   (`cloud_space_compile` with `source`), then compare with the reference for that component.

## Codes by family

| Code | Family | Meaning | Fix |
| :--- | :--- | :--- | :--- |
| `MCL-COMP-001` | Component contract | Unknown prop on a built-in | Remove the prop or use a supported one |
| `MCL-COMP-002` | Component contract | Event not declared by the component | Use a declared event (`references/pages.md` → Events) |
| `MCL-COMP-003` | Component contract | Missing required prop | Add it (often follows a mis-indented property block) |
| `MCL-COMP-004` | Component contract | Static value type/enum mismatch | Fix the literal |
| `MCL-COMP-005` | Component contract | Deprecated `text_input` | Use `input` |
| `MCL-COMP-007` | Component contract | Planned component used (`tree`, `virtual_list`, `date_picker`) | Use a supported one |
| `MCL-COMP-008` | Component contract | `[class: x]` / `[id: x]` component name | Rewrite as `[div]` + `{"class": "x"}` |
| `MCL-STYLE-001` | Style | Invalid declaration | Fix the property/value |
| `MCL-STYLE-002` | Style | class/id rule matches no node | Fix the spelling or declare the class |
| `MCL-STYLE-003` | Style | Stray declaration outside a rule | Indent it under its selector |
| `MCL-LAYOUT-001` | Layout | Unknown `layout` key | Use a supported key (dropped otherwise) |
| `MCL-DISPATCH-001` | Dispatch | Page and MCS method share a name | Rename one |
| `MCL-EVENT-001` | Events | Event on a component with no handler | Bind a method or remove the event |
| `MCL-RUNTIME-001` | Runtime | Bound handler does not exist / event not supported | Add the page method or fix the event name |
| `MCL-RUNTIME-002` | Runtime | Method uses syntax or calls outside the structured subset (e.g. `execute_skill`, poll target rules) | Rewrite within the subset (`references/services-and-data.md`) |
| `MCS-FLOW-001`…`MCS-FLOW-*` | Flow | Method not fully structured | Informational in `compat`; fix for `strict` |
| `MCS-CAP-001` | Capability | A capability port is used | Ensure the hosted runtime provides it (`references/services-and-data.md` → Hosted boundaries) |
| `PAGE_LINK_TARGET_NOT_FOUND` | Routes | Literal navigate/href target has no page file | Fix the path or create the page |
| `PAGE_IN_RESERVED_DIR` | Routes | A page file sits in a reserved directory | Move it or accept it is not routed |
| `ROUTE_CONFLICT` / `ROUTE_*` | Routes | Unsafe or conflicting route | Rename the file |

## Silent traps

These compile cleanly but misbehave. Each is listed with the reference that explains it.

| Symptom | Likely cause | Reference |
| :--- | :--- | :--- |
| Props ignored, or a prop error on the wrong component | Property block placed after a child | `references/pages.md` → View & layout |
| A class rule does nothing | `[class: x]` used as a component, or misspelled class | `references/pages.md` → Style |
| A block never renders | `{when: self.count > 0}` — comparisons are not evaluated | `references/pages.md` → Template control |
| A click runs two actions | Button inside a clickable card under cloud `bubble` dispatch | `references/pages.md` → Events & dispatch |
| `@media`/`@keyframes` line vanishes | Not supported; swallowed into the previous rule | `references/pages.md` → Style |
| Input reads `None`/empty | Read with `model` instead of `input_context`, or read after re-render | `references/forms-and-actions.md` → Inputs |
| Dialog/menu/popover never opens | `open`/`selected` not bound or not written back | `references/data-views.md` → Dialog |
| List rows show literal `$row.x` | Binding written as a plain string, or wrong loop alias | `references/pages.md` → Template control |
| Data disappears after a save | `self.data = {...}` replaced the whole document | `references/services-and-data.md` → `self.data` |
| Update overwrites someone else | `expected_version` omitted or conflict not caught | `references/services-and-data.md` → `db` |
| Page shows a handler error at runtime | Bound method missing from `<script>` | `references/pages.md` → Events & dispatch |
| `CAPABILITY_NOT_AVAILABLE` | Code calls `http`, `env`, `tasks`, `skill`, `mcp`, `browser` or `shell`, or `agent_session` without an eligible same-account DSH client (Web requires an online Web-task client; OAuth MCP/grant calls are never allowed) | `references/services-and-data.md` → Hosted boundaries |
| Chart is blank | Mixed or unsupported data shape | `references/data-views.md` → Charts |
| Data region blank on first paint | Wrapped in `{when: self.is_loading}` | `references/pages.md` → First paint |
| Poll never starts or stops early | Interval < 3000, or `max_failures` reached | `references/pages.md` → Polling |

## Runtime limits

| Limit | Value |
| :--- | :--- |
| `db.query` page size | default 50, capped at 500; a query that would scan more than 20,000 rows answers `QUERY_TOO_BROAD` |
| Poll interval | minimum 3000 ms; next run starts after the previous one finishes |
| `self.data` | one root per write; the whole document is replaced only by explicit assignment |
| Cloud files | text ≤ 2 MiB per file; allowed extensions listed in `SKILL.md` → Editing, searching, viewing |
| Hosted capabilities | `data`, `files` (Space workspace), `urls`, `documents` only |
| Runtime modes | `strict` = structured subset only; `compat` = structured where supported, legacy `exec` otherwise; `legacy` = rollback only |
| Event dispatch | `nearest` in `strict`; **`bubble`** in `compat`/`legacy` unless pinned |

## Reproduce

- Check the relevant scenario file first; it names the prop, contract or rule behind the code.
- Inline-compile a stripped-down source with `cloud_space_compile` to isolate a diagnostic without
  touching the stored file.
- Invoke the MCS method directly with `cloud_space_invoke` and inspect the returned data; then invoke
  the page action with its `route`.
- Render the page (`cloud_space_inspect` `action: "render"`) to see the plain-text result after `init`;
  if the view is what looks wrong, compare it with the bindings in the page source.
- Only read the SDK when the skill has no answer for an uncovered feature or a concrete failure.
