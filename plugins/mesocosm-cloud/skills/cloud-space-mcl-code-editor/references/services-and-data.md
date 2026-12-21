# Services and Data: Methods, Collections, Hosted Boundaries

The backend of a hosted Space: how MCS methods are written, how page and service namespaces stay separate,
how to persist small values in `self.data` and records in `db`, which capabilities the hosted runtime
provides, and how errors behave. Page rendering is in `references/pages.md`; UI patterns are in
`references/data-views.md`.

**Read when:** you write or debug an MCS method, save/query data, handle a version conflict, read a file,
or need to know what hosted code may call.
**Do not read when:** the task is purely visual or only a page layout.

**In this file:** Service methods · Structured subset & budgets · Namespaces · `self.data` · `db` ·
Hosted boundaries · Capability ports · Errors & verification · Complete examples

## Service methods

`main.mcs` holds `def` blocks. There are no classes, no decorators, and no bare top-level code.

```mcs
def create_order:
    @desc: "Create an order and persist it"
    @input:
        user_id(String): "Owner user id"
        amount(Float): "Order amount"
    @return:
        order_id(String): "New order id"
        status(String): "Order status"
    @flow:
        import uuid

        order_id = uuid.uuid4().hex
        db.insert("orders", {
            "id": order_id,
            "user_id": user_id,
            "amount": amount,
            "status": "created",
            "created_at": ctx.now
        })
        return {"order_id": order_id, "status": "created"}
```

- Types: `String`, `Int`, `Float`, `Bool`, `List`, `Dict`, `Object`, `UUID`, `Timestamp`.
- `@desc` is one line in double quotes. `@input` / `@return` declare `name(Type): "description"`.
- Constraints, when the user asks for them: `<Optional>`, `<Range(min, max)>`, `<Length(min, max)>`,
  `<Enum(A, B, C)>`. Keep parameters permissive by default.
- `ctx` carries `ctx.caller`, `ctx.now`, and `ctx.cancel_event`.
- A service can read `self.route.path` / `self.route.query` when its behavior depends on the calling page; do not assume every caller is `/`.
- Inside a service, `self.call("name", arg=value)` calls another service method.
- Return a JSON-serializable object. Do not return a whole collection of large records; project first.
- The method body runs as one transaction: all its `db` writes commit together, and a raised error
  discards them.
- The runtime mode comes from `SPACE.md` `runtime:` (`strict`/`compat`/`legacy`, default `compat`). Code
  that stays in the structured subset behaves the same in every mode.

## Structured subset & budgets

Methods must stay inside the structured subset so they behave identically in `strict` and `compat`:

- Supported: assignment, `if`/`elif`/`else`, `for`, `while`, `break`/`continue`, `try`/`except`/`else`/
  `finally`, `raise ... from ...`, `return`, `del`, synchronous `with`, whitelisted imports, f-strings,
  comprehensions, lambdas, and `await` on service calls.
- Not supported: `class`, decorators, `yield`, nested functions, `global`/`nonlocal`, `match`.
- Whitelisted imports only: `uuid`, `json`, `datetime`, `math`, `re`. Import at the top of `@flow`.
- Host access goes through capability ports (`self.files`, `self.urls`, `self.documents`), not
  filesystem, network, environment, or subprocess.
- A method must stay within its execution budget: one method is one request. Keep it to the work the
  caller needs; split a long multi-step operation or make it resumable through state instead of
  looping over many requests. Do not open a transaction across another request.

## Namespaces

- Page methods and service methods are separate namespaces: `self.foo()` stays in the page, `mcs.foo()`
  calls the service. Cross-namespace calls are errors.
- A page method and an MCS method must never share a name: the compiler reports `MCL-DISPATCH-001`, and
  a service-first resolver (the invoke tool in its default mode) would make the page method
  unreachable. Rename one.
- `self.call("method", arg=value)` is the service-internal call; `mcs.method(...)` is the page→service
  call.

## `self.data`

Small configuration, flags, counters, and single selected values live in `self.data`; write one root at
a time.

```python
# Correct: one root at a time
self.data["settings"] = {"theme": "dark"}
self.data["counter"] = self.data.get("counter", 0) + 1
self.data.update({"settings": {...}, "last_sync": ctx.now})
```

- **Never `self.data = {...}` for a partial update.** It replaces the whole data document and deletes
  every root missing from the new object. Aliased forms (`data = self.data; data["k"] = v; self.data = data`)
  are the same destructive replacement.
- A root is read and written as a whole value; keep roots small and put collections in `db`.
- `self.data["key"]` is shared across pages of the Space; page-local state belongs in the page
  `<script>`.

### Reading data without a method

The inspect tool's data target returns collection names and root keys plus `data_version`; its query
option shows a few records. That is a diagnostic view — real reads and writes stay in MCS.

### Migrating a large `self.data` collection

1. Read the old structure, write each record with `db.insert` (or upsert) the first time.
2. Switch reads to `db.query`/`db.get` with the old key as a temporary fallback.
3. Delete the old root only after the collection is verified; keep a rebuild method for rollback.

## `db`

Records and lists belong in collections.

- `db.query(collection, where=None, fields=None, order=None, limit=50, cursor=None)` returns a
  list-like page with `next_cursor` / `total`; `limit` is capped at 500.
- `fields` is a projection whitelist (the `id` stays). `order` takes up to 3 `(field, "asc"|"desc")`
  pairs.
- `where` matches top-level fields only, with equality plus `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`,
  `$in`, `$nin`, `$like`, `$exists`.
- Every record carries `_version`. Pass it back as `expected_version` on `db.update`; a moved record
  raises `CONFLICT` (a `ValueError`). Catch it, re-read, and return a structured `conflict` result so
  the page can refresh instead of overwriting another edit. Re-reading the version in the same method
  protects nothing: one method is one transaction.
- `db.get(collection, id)`, `db.count(collection, where=None)`, `db.insert(collection, record)`,
  `db.update(collection, id, patch, expected_version=...)`, `db.delete(...)`, `db.batch(...)`, and
  `db.tx()` are the write surface.
- Collection names: ≤ 64 characters, `[A-Za-z0-9][A-Za-z0-9_.-]*`, stable and plural (`kb_nodes`,
  `mail_messages`).
- **One MCS method is one transaction.** All `db` writes and `self.data` root writes commit together; a
  raised error discards them. The hosted store bumps the Space `data_version` once per successful
  method.
- Hosted storage is durable and counts against the Space quota. A query that has to scan more than
  20,000 rows answers `QUERY_TOO_BROAD`: narrow `where`, project fewer fields, or paginate.

## Hosted boundaries

The cloud runtime exposes `data`, the pure `urls` and `documents` helpers, and `files` **rooted at the
Space workspace**. Everything else answers `CAPABILITY_NOT_AVAILABLE` with `{"capability": "<name>"}`:

| Not available in a hosted Space | Consequence |
| :--- | :--- |
| `http` / outbound network | No `http.get_json(...)`, no fetching public APIs from MCS |
| `env` | No environment secrets or host variables |
| `tasks` | No host task execution port |
| `skill` | No `self.execute_skill(...)` / `mcs.execute_skill(...)` |
| `mcp` | No `self.call_mcp(...)` / `mcs.call_mcp(...)` |
| `agent_session` | Conditional: a first-party logged-in Web session can trigger a same-account online DSH client that accepts Web tasks and advertises `agent_session`; OAuth MCP/grant calls still get `CAPABILITY_NOT_AVAILABLE` |
| `browser` / `shell` | No browser automation, no shell |

So in cloud code:

- Do not write `execute_skill` or `call_mcp` calls. They compile and then fail at runtime with
  `CAPABILITY_NOT_AVAILABLE`; that is a design error, not a bug to debug.
- `trigger_agent_session` is available to a **first-party logged-in Web session** (the account's embedded
  session, not an OAuth MCP/grant call) and to the signed-in DSH Cloud Space plugin (the Host injects its
  plugin-level client proof). The Web path requires a same-account online DSH client with the
  `agent_session` capability and `accepting_web_tasks` enabled. With one eligible client it is selected automatically;
  with several, the Web target selection (or session continuation) chooses one, otherwise the result is
  `agent_client_required`. OAuth MCP/grant calls and accounts without an eligible client get
  `CAPABILITY_NOT_AVAILABLE` with no session created. Do not treat that as a transient retry loop; tell
  the user to open DSH and sign in, or to enable Web tasks for the target client.
- There is no Agent-facing scheduling tool for cloud Spaces and no scheduled tasks. For periodic refresh
  inside a page, use the MCL `poll` block (`references/pages.md` → Polling); for work that must run
  outside a page visit, say it is not available and propose a different design.
- Cloud Agent trigger contract: `mcs.trigger_agent_session(user_prompt=..., mode="return_content" |
  "initiate_only", session_id=...)` returns immediately on acceptance with `success`, `session_id`,
  `is_new_session`; `model_id` and `assistant_message` are empty. Poll
  `mcs.agent_session_state(session_id=...)` until `status` is `idle` (read `assistant_message`) or
  `unknown` (read `error_code` / `error_message`). While a turn is `pending`/`claimed`/`running`,
  `agent_session_state` reports `running`; a second trigger for that session answers `session_busy`. An
  unknown `session_id` answers `session_not_found` and is never silently replaced by a new session.
  `initiate_only` and `return_content` have the same immediate cloud behavior; the Host finishes the
  turn in the background and writes the result back. The Host always uses the DSH default model, never a
  cloud model id. When an Agent session is started from a cloud turn, its `cloud_space_*` tools default
  to that Space; an explicit `space` argument still wins. A service method can also call
  `self.trigger_agent_session(...)` and `self.agent_session_state(...)`.
- No outbound HTTP: a page cannot fetch a public API; data arrives through the user, an upload, or an
  MCS method that only works on Space data.
- The renderer shows data-bound placeholders automatically; do not hand-write loading gates.

## Capability ports

- `files` *is* available: `files.read_text`, `read_bytes`, `exists`, `stat` work inside the Space
  workspace, and each host operation returns `.ok` / `.value` / `.error`. Check `.ok` before using
  `.value`. Writes through the `files` port become Space files on the same commit
  (`files_changed` in the invoke result).
- `urls` helpers (`quote`, `unquote`, `urlencode`, `parse_qs`, `urlsplit`, `urljoin`) return values
  directly.
- `documents` (`csv_rows`, `html_to_text`, `xlsx_sheets`, `docx_to_markdown`, `pdf_to_text`) returns a
  `CapabilityResult`. Both `urls` and `documents` are always enabled in the hosted runtime.

```mcs
def read_manifest:
    @desc: "Read a text file from the Space workspace"
    @flow:
        result = self.files.read_text("SPACE.md")
        if not result.ok:
            return {"ok": False, "error": str(result.error)}
        return {"ok": True, "text": result.value}
```

## Errors & verification

- Expected business outcomes are returned as data (`{"success": False, "message": ...}`), not raised
  exceptions; the page shows them with `notice` or `form_field.error`.
- A raised error discards the method's transaction and surfaces as an invocation error.
- A version mismatch on `db.update` raises `ValueError`; catch it and return `conflict: True` with the
  latest record.
- A missing file in `files.read_text` is `.ok: False`, not an exception.
- After writing a method, compile `main.mcs` until it reports no errors, then invoke the method once
  with realistic arguments and check the returned data.

## Complete examples

### Insert with validation

```mcs
def create_note:
    @desc: "Create a note after validating the title"
    @input:
        title(String): "Note title"
        body(String): "Note body"
    @return:
        success(Bool): "Whether the note was stored"
        note(Dict): "Stored record"
    @flow:
        import uuid
        clean = title.strip()
        if not clean:
            return {"success": False, "message": "Title is required"}
        record = {
            "id": uuid.uuid4().hex,
            "title": clean,
            "body": body,
            "created_at": ctx.now,
        }
        db.insert("notes", record)
        return {"success": True, "note": record}
```

### Update with a version check

```mcs
def rename_document:
    @desc: "Rename a document; report a version conflict instead of overwriting"
    @input:
        doc_id(String): "Document id"
        title(String): "New title"
        expected_version(Int): "Record _version the page rendered"
    @flow:
        try:
            updated = db.update("documents", doc_id, {"title": title}, expected_version=expected_version)
            return {"success": True, "record": updated}
        except ValueError:
            latest = db.get("documents", doc_id)
            return {"success": False, "message": "Document changed; reload and retry.", "latest": latest}
```

### Read a file from the Space workspace

```mcs
def load_policy:
    @desc: "Read the policy text kept beside the page sources"
    @flow:
        result = self.files.read_text("notes/policy.md")
        if not result.ok:
            return {"found": False, "text": ""}
        return {"found": True, "text": result.value}
```

### Wrap a paged query for a page

```mcs
def list_rows:
    @desc: "One page of records, newest first"
    @input:
        limit(Int): "Page size"
        cursor(String): "Cursor from the previous page"
    @return:
        rows(List): "Records"
        next_cursor(String): "Cursor for the next page"
    @flow:
        page = db.query(
            "documents",
            fields=["id", "title", "updated_at"],
            order=[("updated_at", "desc")],
            limit=limit,
            cursor=cursor or None
        )
        return {"rows": list(page), "next_cursor": page.next_cursor}
```
