# Data Views: Tables, Lists, Pagination, Charts, Overlays

How data is shown and inspected: tables and lists, paging, empty/loading states, charts with their data
contracts and styling, and the overlay/feedback components (`dialog`, `menu`, `popover`, `tooltip`,
`badge`, `avatar`, `progress`). Reading inputs is in `references/forms-and-actions.md`; querying data is in
`references/services-and-data.md`; page layout is in `references/pages.md`.

**Read when:** the request mentions a list, table, sorting, row selection, paging, a dashboard or chart,
a detail popup, a dropdown menu, a tooltip, or a status badge.
**Do not read when:** the task is only about a form, a page layout, or an MCS method.

**In this file:** Table · Lists · Pagination · Empty & loading · Charts · Dialog · Menu · Popover ·
Tooltip · Badge/avatar/progress · Events · Complete example

## Table

`[table]` is the row/column surface. It does not fetch data; bind `rows` to page state.

| Prop | Required | Contract |
| :--- | :--- | :--- |
| `columns` | yes | List of `{key, label, align, sortable}`; `align` is `left` / `center` / `right` |
| `rows` | yes | List of row objects, usually `"$rows"` |
| `row_key` | no | Field used as the row identity; default `id` |
| `selectable` | no | Enables selection; `input_context` = selected row keys |
| `sort_by`, `sort_order` | no | Controlled sort field and `asc` / `desc` |
| `state` | no | `default` / `loading` / `empty` / `error` |
| `empty_text`, `error_text` | no | Copy for the empty/error rows |
| `aria_label` | no | Accessible name |

Events:

| Event | Payload | Meaning |
| :--- | :--- | :--- |
| `change` | selected row keys | Selection changed |
| `sort` | `sort_by`, `sort_order` | A sortable header was clicked |
| `click` | row (record), `value` (row key) | A row was clicked |

```mcl
<view>
[table]
    {
        "id": "orders_table",
        "columns": [
            {"key": "order_no", "label": "Order", "align": "left"},
            {"key": "amount", "label": "Amount", "align": "right", "sortable": true},
            {"key": "status", "label": "Status", "align": "center"}
        ],
        "rows": "$order_rows",
        "row_key": "id",
        "selectable": true,
        "sort_by": "$sort_by",
        "sort_order": "$sort_order",
        "state": "$table_state",
        "empty_text": "No orders yet",
        "onClick": "open_order",
        "onSort": "sort_rows",
        "onChange": "select_rows"
    }
</view>
```

- Sorting is **controlled**: the `sort` handler sets `self.sort_by` / `self.sort_order` and reloads.
- Selection is read from `input_context` of the table (`row_key` values); it is not a row `checked` flag.
- `table` has no built-in edit/delete controls; put row actions in the detail dialog (cloud bubble
  dispatch).

## Lists

A list is an `{each}` loop over bound state, with a controlled action per row.

```mcl
{each: self.rows as row}
[div]
    {"class": "list-row", "onClick": "open_row($row.id)"}
    [text]
        {"class": "list-title", "text": "$row.title"}
    [text]
        {"class": "list-meta", "text": "$row.updated_at"}
```

- Use `row_key` on the table, or a stable `id` in the loop's handler expression, to identify a row.
- A loop row can show the same binding repeatedly; never rely on loop-scoped ids with
  `get_view_component` (it returns the last mounted instance).

## Pagination

`[pagination]` is controlled by page state.

| Prop | Meaning |
| :--- | :--- |
| `page` | current page, 1-based; bind `"$page"` |
| `pages` | total pages; bind `"$pages"` |
| `size` | optional page size for display |
| `onChange` | bound handler; receives the new page number |

```mcl
[pagination]
    {"id": "rows_pagination", "page": "$page", "pages": "$pages", "onChange": "load_page"}
```

The handler sets `self.page` from the event and reloads the slice; the component never fetches data.

## Empty & loading

- Declare real defaults in `state:` (`[]`, `""`, `0`, `False`).
- Bind data components directly; do **not** wrap them in `{when: self.is_loading}` — the renderer paints
  static content first and swaps placeholders as data arrives.
- `table` has its own empty state via `empty_text` and `state: "empty"`; a loop over an empty list
  simply renders nothing, so add a separate `{when: self.has_rows}` block for the empty message.
- Do not invent demo rows to make the layout look right.

## Charts

`[chart]` renders a chart from `type` and `data`; optional `title`, `empty_text`; give it an `id`.

| Data shape | Use for |
| :--- | :--- |
| Bare numeric list | single-series `line`/`bar`/`area` |
| `{"labels": [...], "series": [number, ...]}` | category axis, one series |
| `{"labels": [...], "series": [{"series_name": "...", "values": [...]}]}` | multiple series; every item needs both `series_name` and `values` |
| `{"labels": [...], "candles": [...]}` | `candlestick`; each item needs `open_price`, `close_price`, `lowest_price`, `highest_price`; optional `volume_series` with the same length |
| Native engine configuration object | any type; build the whole object in one place |

Do not mix shapes. `pie` does not take a bare numeric list.

### Chart styling

Chart styling uses the container (plain CSS) plus `chart-`-prefixed fields (`chart-color-palette`,
`chart-title-color`, `chart-legend-show`, `chart-grid-*`, `chart-axis-*`, `chart-line-*`,
`chart-bar-border-radius`, `chart-pie-radius`, `chart-candlestick-up-color`, …). `chart-` fields may only
be bound to `[chart]` or its class/id selector. Default height is `240px`.

```mcl
[chart]
    {
        "id": "sales_chart",
        "type": "bar",
        "title": "Monthly sales",
        "data": "$sales_data"
    }
```

`sales_data` in state: `{"labels": ["Jan", "Feb"], "series": [120, 180]}`. Keep the full chart data in a
page state field and bind `"data": "$sales_data"` rather than inlining large literals.

## Dialog

`[dialog]` is the cloud-safe home for mutating buttons: focus trap, Escape and focus restoration are
built in. `open` is controlled.

| Prop | Meaning |
| :--- | :--- |
| `open` | boolean, bind `"$detail_open"`; the dialog renders only when true |
| `title` | heading; bind state text |
| `size` | `sm` / `md` / `lg` |
| `close_text` | label of the close control |
| `close_on_backdrop` | whether clicking the backdrop closes it |

Events: `close` / `backdrop` — call a page method that sets `open` to `False`.

```mcl
[dialog]
    {
        "id": "detail_dialog",
        "open": "$detail_open",
        "title": "$detail_title",
        "close_text": "Close",
        "close_on_backdrop": false,
        "onClose": "close_detail"
    }
    [markdown]
        {"text": "$detail_body"}
    [button]
        {"id": "advance_btn", "text": "Advance", "onClick": "advance"}
```

- A dialog renders its children only while `open` is true; the page owns the state.
- Put submit/cancel buttons inside the dialog body, not on the card that opened it.

## Menu

`[menu]` / `[dropdown]` (`dropdown` is an alias; prefer `menu`): `items` as `{label, value}` or strings,
`open` controlled, event `select` with the chosen value. Use a menu for a small action list; use a
dialog for anything with inputs.

## Popover

`[popover]` attaches a small panel to a trigger: `title`, `text`, `open` controlled, `placement`
(`top`/`bottom`/`left`/`right`). Closed content is hidden; give the trigger an explicit `id` when its
state is read from a page method.

## Tooltip

`[tooltip]` wraps a child and shows `content` on hover/focus; display-only, no event. Use it for an icon
button's label, not for data the user must read.

## Badge, avatar, progress

| Component | Props |
| :--- | :--- |
| `[badge]` | `text`; optional tone/kind for status colour |
| `[avatar]` | `name` (initials fallback) or `src` |
| `[progress]` | `value` 0–100; optional `max` |

All display-only; no events.

## Events

| Component | Event | Payload |
| :--- | :--- | :--- |
| `table` | `click` | row record (`row_key` identifies it) |
| `table` | `sort` | `sort_by`, `sort_order` |
| `table` | `change` | selected row keys |
| `dialog` | `close`, `backdrop` | none |
| `tab_view` | `change` | active tab key |
| `pagination` | `change` | new page |
| `menu` | `select` | chosen value |
| `notice` | `close` | none |

Every bound handler must exist in the page `<script>`; its component needs an explicit `id`.

## Complete example: sortable table + detail dialog

```mcl
<view>
[table]
    {
        "id": "orders_table",
        "columns": [
            {"key": "order_no", "label": "Order", "align": "left"},
            {"key": "amount", "label": "Amount", "align": "right", "sortable": true},
            {"key": "status", "label": "Status", "align": "center"}
        ],
        "rows": "$order_rows",
        "row_key": "id",
        "sort_by": "$sort_by",
        "sort_order": "$sort_order",
        "empty_text": "No orders yet"
    }

[dialog]
    {
        "id": "detail_dialog",
        "open": "$detail_open",
        "title": "$detail_title",
        "close_text": "Close",
        "onClose": "close_detail"
    }
    [markdown]
        {"text": "$detail_body"}
    [button]
        {"id": "advance_btn", "text": "Advance", "onClick": "advance"}
</view>

<script>
state:
    order_rows: []
    has_rows: False
    sort_by: "amount"
    sort_order: "desc"
    detail_open: False
    detail: {}
    detail_title: ""
    detail_body: ""

def init:
    @flow:
        self.order_rows = await mcs.list_orders(sort_by=self.sort_by, sort_order=self.sort_order)
        self.has_rows = len(self.order_rows) > 0

def sort_rows:
    @flow:
        self.order_rows = await mcs.list_orders(sort_by=self.sort_by, sort_order=self.sort_order)
        self.has_rows = len(self.order_rows) > 0

def open_order:
    @input:
        order_id(String): "Row id from the table click"
    @flow:
        self.detail = await mcs.order_detail(order_id=order_id)
        self.detail_title = self.detail["order_no"]
        self.detail_body = self.detail["body"]
        self.detail_open = True

def advance:
    @flow:
        result = await mcs.advance_order(order_id=self.detail["id"])
        self.detail = result["order"]
        self.order_rows = result["rows"]
        self.detail_open = False

def close_detail:
    @flow:
        self.detail_open = False
</script>
```

The exact props of `table`/`dialog` in the example follow the contract tables above; when the renderer
warns about a prop, check `MCL-COMP-*` in `references/troubleshooting.md`.

### Pitfalls

- `table` does not fetch; bind `rows` to state and reload in handlers.
- `dialog`/`menu`/`popover` do not open themselves; bind `open` and write it back.
- Loop rows with an `onClick` can contain no mutating buttons on cloud (bubble dispatch).
- Chart data shape must be one of the listed contracts; mixing them yields an empty chart.
- `state: "loading"` on `table` is for explicit states; do not gate data regions on `is_loading`.
