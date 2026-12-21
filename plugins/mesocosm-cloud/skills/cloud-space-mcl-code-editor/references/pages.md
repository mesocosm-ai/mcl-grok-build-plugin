# Pages: Files, Layout, Style, and First Paint (Cloud)

Everything that belongs to one `.mcl` file in a hosted Space: how the file becomes a route, how the view tree and
its layout are written, how styles are scoped, how page state and `init` work, what the first paint shows,
and how in-page polling behaves. Service methods and persistent data are in `references/services-and-data.md`;
tables, charts, and overlays are in `references/data-views.md`; forms and inputs are in
`references/forms-and-actions.md`.

**Read when:** you create or move a page, build or restructure a `<view>`, write `<style>`, wire a page
handler, debug why a page renders but looks wrong, or add an in-page refresh.
**Do not read when:** the task is only about a table, border, form, or MCS method — use the scenario file
named in `SKILL.md`.

**In this file:** Page file & routes · Navigation · View & layout · Events & dispatch · Style · Page script ·
First paint · Media & actions · Polling

## Page file & routes

A page is a file. The path is the route — there is no route table, no page manifest, and no directory
default page.

| File | Route |
| :--- | :--- |
| `main.mcl` | `/` |
| `sub_pages/kb.mcl` | `/sub_pages/kb` |
| `sub_pages/kb/detail.mcl` | `/sub_pages/kb/detail` |
| `settings.mcl` | `/settings` |
| `assets/icon.mcl` | not a page (reserved directory) |

Rules:

- `main.mcl` always owns `/`; `main` is not a usable route segment. Do not create `index.mcl`: to get
  `/sub_pages/kb`, write `sub_pages/kb.mcl`.
- Reserved directories never route: `assets/`, `data/`, `skills/`, `tests/`, `runtime/`,
  `references/`, `scripts/`, `node_modules/`, and any `.`-prefixed directory. A `.mcl` there is a
  resource; the compiler reports `PAGE_IN_RESERVED_DIR` as information.
- Routes are case-sensitive and limited to 8 levels / 256 characters. Unsafe segments or a
  case-insensitive collision fail with `ROUTE_*` / `ROUTE_CONFLICT`.
- Renaming or moving a file changes its URL. There is no redirect table; update every `navigate` and
  internal `href` that pointed at it.
- All pages share one `main.mcs`, but each page owns its `<script>` state and methods. A page must
  never assume another page's state exists; shared values belong in `self.data` or `db`.
- A cloud Space has no local directory: moving a page means writing the new file and deleting the old
  one, then re-checking navigation targets.

### Navigation

```mcl
<script>
def open_detail:
    @flow:
        self.navigate("/sub_pages/kb/detail", {"id": self.selected_id})

def open_sibling:
    @flow:
        self.navigate("./edit", {"id": self.selected_id})

def close_detail:
    @flow:
        self.back()

def reset_to_main:
    @flow:
        self.replace("/")
</script>
```

| Call | Meaning |
| :--- | :--- |
| `self.navigate("/sub_pages/kb/detail", {"id": node_id})` | Absolute route from the Space root |
| `self.navigate("./edit")` | Relative to the current **route directory** |
| `self.navigate("../list")` | One level up |
| `self.navigate("/", {}, replace=True)` / `self.replace("/")` | Replace the current history entry |
| `self.back()` | In-tab history back |
| `self.route.path` / `self.route.query` | Current route path and query map |

- Parameters travel as a query string only. There are no `/detail/:id` patterns.
  `self.navigate(path, {"id": ...})` produces `?id=...`; the target reads
  `self.route.query["id"]` (values are strings).
- `params` **replaces** the current query; it is not merged. Pass every parameter the target needs.
- A relative target resolves against the current route directory, not the file directory: on
  `/sub_pages/kb` (file `sub_pages/kb.mcl`), `./detail` means `/sub_pages/detail`; use `./kb/detail`
  or the absolute route to reach `/sub_pages/kb/detail`.
- `link_button` with an href starting with `/` and no scheme is intercepted as page navigation;
  `http(s)://`, `mailto:`, and `//host/...` stay external.
- A literal navigation target or internal `href` is checked at compile time; a missing page is
  `PAGE_LINK_TARGET_NOT_FOUND` (warning). A target assembled from variables can only fail at runtime,
  so prefer literal routes.

### When to split pages

| Situation | Prefer |
| :--- | :--- |
| Large distinct surfaces (list, detail, settings) users may deep-link to | Separate `.mcl` files |
| Small variations of one surface (tab, dialog, step) | One page with `view_mode` / `{when}` state |
| A page that must keep long-lived state while another opens | Separate pages plus `self.data` for the shared value |
| A surface that differs only by one record | One page; pass the record id as a query parameter |

## View & layout

`<view>` is an indentation-based tree. A component is `[name]`, optionally followed by a JSON property
block. Hierarchy is line breaks + indentation of child components.

```mcl
<view>
[div]
    {"class": "page"}
    [header]
        {
            "layout": {"direction": "row", "justify": "between", "align": "center", "gap": 12}
        }
        [text]
            {"text": "$title"}
        [button]
            {"id": "refresh_btn", "text": "Refresh", "onClick": "refresh"}
</view>
```

Rules:

- **The property block starts on the line after its component, indented one level deeper, and before
  any children.** Written after a child, it attaches to the child. Written on the component line, it is
  a parse error or silently dropped.
- `"$path"` is a dynamic binding (`"text": "$task.name"`); literal strings are plain.
- `{when: expr}` renders conditionally; `{each: self.rows as row}` loops (see also "Template control" below).
- Events live in the property object: `"onClick": "handler"`.
- `id` is optional but unique per page; every component with an event needs an `id`, as does anything
  read with `self.get_view_component("id")`.
- Unknown component names render as a universal `div`. Never write `[div]` with inline `"style"` in the
  view; layout/colour belongs in the style block. `[class: x]` and `[id: x]` are **not** valid component
  syntax: write `[div]` + `{"class": "x"}` and style `{"class":"x"}`.
- Do not invent a component name; an unknown name is just a plain element.

### Layout block

Use the `layout` property instead of free positioning:

```mcl
[card]
    {
        "id": "card",
        "layout": {"direction": "row", "gap": 12, "align": "center", "justify": "between", "wrap": true}
    }
```

| Key | Values |
| :--- | :--- |
| `direction` | `row`/`column`/`horizontal`/`vertical` |
| `gap`, `padding`, `margin` | number or CSS shorthand |
| `align` | `start`/`center`/`end`/`stretch`/`baseline` |
| `justify` | `start`/`center`/`end`/`between`/`around`/`evenly` |
| `wrap` | `true`/`false` |
| `width`, `height`, `min_width`, `min_height` | number / CSS length / `"full"` |

Unknown keys emit `MCL-LAYOUT-001`. Colours, typography and radius belong in the style block.

### Built-in vs universal components

A built-in component has a contract: documented props, declared events, a rendered structure and default
focus/behaviour. A universal component (`div`, `span`, `text`, or any unknown name) only renders its
children. Prefer the built-ins whose section is linked in `SKILL.md` → Component → Document; use a
universal node when no built-in fits, and style it by class.

### Template control

Conditional and loop blocks are template syntax, not components:

```mcl
{when: self.has_rows}
[table]
    {"id": "rows_table", "columns": [{"key": "title", "label": "Title"}], "rows": "$rows"}

{each: self.rows as row}
[div]
    {"class": "row", "onClick": "open_row($row.id)"}
    [text]
        {"text": "$row.title"}
```

- `{when}` evaluates only truthiness, `==`, `!=`, `not`, `and`, `or`. A comparison like
  `{when: self.count > 0}` is parsed as a path and returns `false` silently — the block disappears.
  Compute a boolean field in a page method and bind that:

```mcl
{when: self.has_rows}
```

```python
def reload:
    @flow:
        self.rows = await mcs.list_rows(limit=20)
        self.has_rows = len(self.rows) > 0
```

- Loop items expose `$item` (or the alias) inside the loop body. A handler written on a loop item
  receives the item id through its expression (`"onClick": "open_detail($item.id)"`).

## Events & dispatch

Events are declared in the property object and bound to a page method:

```mcl
[button]
    {"id": "save_btn", "text": "Save", "onClick": "save"}

[input]
    {"id": "title_input", "placeholder": "Title", "onChange": "on_title_change"}
```

- The bound method must exist in the page `<script>`; a missing handler fails at runtime
  (`MCL-RUNTIME-001`).
- An event-bound component needs an explicit `id`.
- Declared events per built-in: `button` `click`; `input`/`textarea`/`select`/`radio`/`checkbox`
  `change`; `table` `click`/`sort`/`change`; `dialog` `close`/`backdrop`; `tab_view` `change`;
  `pagination` `change`; `menu` `select`; `notice` `close`; `upload` `change`. An undeclared event is
  `MCL-COMP-002`.
- Handlers with parameters read them from the event: `"onClick": "open_detail($item.id)"` passes the
  loop item's `id` to `open_detail`'s `@input`.
- **Event dispatch is not the same on cloud.** With no `event_dispatch` pin, cloud defaults to `nearest`
  in `strict` but **`bubble` in `compat`/`legacy`**. In `bubble` mode a click on a button inside a
  clickable card runs the button handler *and* the card's `onClick`.
- For cloud pages: do not put an action button inside a card that also has `onClick`. Put `onClick` on
  the card only if the whole card is one action, or keep the card inert and put edit/delete/status
  actions inside a detail `dialog` the card opens.
- If both handlers must run, write `{"handler": "open_card", "bubble": true}` explicitly and say why. A
  plain string handler does not suppress the ancestor in `bubble` mode.
- Prefer the **detail-dialog pattern**: card click opens details, dialog holds the mutating buttons.
  One click then does exactly one thing in every mode.
- Do not switch an existing Space to `strict` unless the user asks: it changes dispatch and can reject
  previously working code.

## Style

A file has exactly one `<view>`, one `<style>`, and one `<script>`, in that order; each module may
appear once.

The style block is a nesting of selector → declarations, indented with 4 spaces:

```mcl
<style>
[button]
    padding: 8px 16px
    border: none
    border-radius: 4px
    background-color: var(--mcl-accent, #1890ff)
    color: #fff
</style>
```

### The only three selector forms

| Selector | Matches |
| :--- | :--- |
| `[component]` | every component of that type |
| `{"class":"name"}` | nodes declared with `{"class": "name"}` |
| `{"id":"name"}` | the node with that `id` |

- Precedence: id > class > component > default.
- Pseudo-classes go **after** the selector: `[button]:hover`, `{"class":"nav-item"}:hover`,
  `{"id":"submit-btn"}:disabled`.
- A nested rule is written indented under its parent:

```mcl
{"class": "toolbar"}
    display: flex
    gap: 8px
    {"class": "toolbar-item"}
        flex: 1
```

- A rule whose class/id matches no node is reported as `MCL-STYLE-002` — usually a misspelled class or
  `[class: x]` used as a component.
- The renderer does not support `@media`, `@supports`, `@keyframes`, or `@import`; the line is
  swallowed into the previous rule. Adapt with the layout block, `wrap`, `minmax()` and `max-width`.
- Never write an inline `"style"` property to the view when a rule would do; layout values belong in the
  `"layout"` object.

### Theme tokens

Prefer the injected tokens over duplicating a palette: `--mcl-surface`, `--mcl-bg`, `--mcl-border`,
`--mcl-text-main`, `--mcl-text-muted`, `--mcl-accent`, `--mcl-interactive`, `--mcl-danger`,
`--mcl-success`, `--mcl-warning`, `--mcl-radius`, `--mcl-shadow`. Always provide a fallback
(`var(--mcl-accent, #1890ff)`) so a page renders without the host tokens.

## Page script

```mcl
<script>
state:
    rows: []
    has_rows: False
    detail: {}

def init:
    @desc: "Load the first page of records"
    @flow:
        self.rows = await mcs.list_rows(limit=20)
        self.has_rows = len(self.rows) > 0

def open_detail:
    @input:
        record_id(String): "Row id"
    @flow:
        self.navigate("/sub_pages/detail", {"id": record_id})

def go_back:
    @flow:
        self.back()
</script>
```

- `state:` declares reactive state with real defaults (`{}`, `[]`, `""`, `False`).
- Methods are `def name:` with optional `@desc`, `@input`, `@return`, `@flow`.
- Local calls use `self.method_name()`; state is `self.state_name`; inputs are
  `self.get_view_component("id").input_context`.
- Backend calls use `await mcs.method_name(arg=value)`.
- Methods stay inside the structured subset described in `references/services-and-data.md`.
- A `poll` block (`@desc`, `@target` with `method`, `@interval` `every_ms`, `@policy` `auto_start`)
  refreshes data on a timer; steer it with `self.start_poll("name")`, `self.pause_poll("name")`,
  `self.run_poll_once("name")`. A poll may only bind to a page method, and that method must own its
  query, state write, and error handling.
- Navigation: `self.navigate(path, params)`, `self.navigate(path, params, replace=True)`,
  `self.replace(path)`, `self.back()`. Read `self.route.path` / `self.route.query`.

## First paint and automatic skeletons

The renderer paints static content first and swaps in placeholders as data arrives.

- Declare real defaults in `state:` (`{}`, `[]`, `{"labels": [], "series": []}`, `""`, `False`).
- Bind the final state directly; do **not** wrap data regions in `{when: self.is_loading}` /
  `{when: not self.is_loading}`.
- Do not invent demo rows to make the layout look right.
- Assign each independent query as it returns so earlier blocks render first.
- `skeleton_rows: 3` adjusts a loop's placeholder count, `skeleton: "off"` keeps an intentionally blank
  value blank.
- An empty array renders the bound component's own `empty_text`/empty state.

```mcl
<script>
state:
    rows: []
    has_rows: False

def init:
    @flow:
        self.rows = await mcs.list_rows(limit=20)
        self.has_rows = len(self.rows) > 0
</script>
```

## Media & actions

| Component | Declaration | Props |
| :--- | :--- | :--- |
| Image | `[img]` | `url` |
| Video | `[video]` | `url` |
| SVG | `[svg]` | inline `content:` in its style rule |
| Markdown | `[markdown]` | `text` |
| Link button | `[link_button]` | `href`, `text` |
|Tabs | `[tab_view]` | `tabs`, controlled `active` (see `references/data-views.md`) |

SVG content must be declared as a `content:` property in the style block:

```mcl
<view>
[svg]
    {"id": "status_icon", "class": "icon"}
</view>

<style>
{"id":"status_icon"}
    width: 24px
    height: 24px
    color: #22c55e
    fill: none
    stroke: currentColor
    stroke-width: 2
    content: <svg viewBox="0 0 24 24" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"><path d="M5 12l4 4L19 6"/></svg>
</style>
```

- A `link_button` with an absolute path (`/sub_pages/kb`) navigates inside the Space; an external URL
  opens externally.
- `markdown` renders Markdown text from `text` (bind `"text": "$detail_body"`).

## Polling

`poll` refreshes page data on a timer while the page is visible. It is **not** a scheduled task: it
stops when the page is closed, and it must never trigger an Agent session.

```mcl
<script>
state:
    stats: {}
    polling_enabled: True

def refresh_stats:
    @flow:
        self.stats = await mcs.get_stats()

poll refresh_stats:
    @desc: "Refresh stats every 10 seconds"
    @target:
        method: "refresh_stats"
    @interval:
        every_ms: 10000
    @policy:
        auto_start: true
        pause_when_hidden: true
        overlap: "skip"
        max_failures: 3
        stop_when: "self.polling_enabled == false"
</script>
```

| Field | Default | Contract |
| :--- | :--- | :--- |
| `@target.method` | — | Page method to run; it must exist (`MCL-RUNTIME-002`) |
| `every_ms` | 10000 | Minimum 3000; the next run is scheduled after the previous one finishes |
| `auto_start` | true | Start on mount |
| `pause_when_hidden` | true | Pause while the panel is hidden, resume when visible |
| `overlap` | `skip` | `skip` drops a tick while the previous call is in flight; `allow` runs both |
| `max_failures` | 3 | Consecutive failures stop the poll (`error_stopped`) |
| `stop_when` | `manual` | `manual` / `page_destroy` / `max_failures`, or a state expression evaluated after each run; truthy stops the poll |

Rules:

- The poll target method cannot call `trigger_agent_session` (`MCL-RUNTIME-002`); that host call does not
  exist on cloud.
- Poll only refreshes what the page shows. There is no background scheduling in a hosted Space.
- Do not poll faster than the work takes; a 3s interval with a 5s method means permanent skipping.
- There is no page-script API to start or pause a poll; control it through `auto_start`, visibility, and
  `stop_when`.
