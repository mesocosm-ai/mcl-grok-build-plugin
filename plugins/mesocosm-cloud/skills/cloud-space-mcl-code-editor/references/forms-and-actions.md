# Forms and Actions: Inputs, Validation, Upload, Submit

How a user gets data into a page and triggers work: reading input components, wrapping them in
`form_field`, uploading files, wiring buttons, showing feedback, and structuring the submit flow.
Page layout, tables, and dialogs live in `references/pages.md` and `references/data-views.md`.

**Read when:** the request mentions a search box, filter, form, text field, checkbox, upload, save
button, or validation message.
**Do not read when:** the task is only about displaying a list, a chart, a dialog, or an MCS method.

**In this file:** Inputs & `input_context` · Form field & rules · Upload · Actions · Notice · Event
payloads · Submit flow

## Inputs & `input_context`

All input components **drop `model` two-way binding**. Read the value at call time:

```mcl
def handle_search:
    @flow:
        keyword = self.get_view_component("keyword_input").input_context
        status = self.get_view_component("status_select").input_context
```

| Component | Declaration | Key props | `input_context` |
| :--- | :--- | :--- | :--- |
| Text input | `[input]` | `placeholder`; `"type": "password"` | `String` |
| Dropdown | `[select]` | `options: [...]` | selected value |
| Radio | `[radio]` | `options`, `"默认选中项"` | selected value |
| Checkbox | `[checkbox]` | `options`, `"默认选中项"` (list) | `List` of selected |
| Time | `[time_select]` | `"时间格式"`, `"默认时间"` | `String` |
| Upload | `[upload]` | `"接收文件类型"`, `"最大文件大小"` | `List[Object]` (`file_name`, `file_size`, `file_type`, `file_path`) |
| Download | `[download]` | `"下载文件URL"`, `"下载文件名"` | — |

- Chinese keys are literal syntax tokens; write them exactly.
- Every input read by `get_view_component` needs an explicit `id`.
- `select` / `radio` return the raw option value; when options are objects, the value is the `value`
  field, not the label.
- `value` is an initial/controlled display value, not a two-way binding; reading always goes through
  `input_context`.
- `select` options may be strings or `{label, value}` objects; `table` and list rows are shown as-is.
- The renderer paints placeholders automatically while data is loading; input components stay usable.

## Form field & rules

`[form_field]` wraps exactly one input child and wires its label, hint, error, and ids.

| Prop | Meaning |
| :--- | :--- |
| `label` | Visible label |
| `hint` | Helper text |
| `error` | Explicit error text; wins over rule results |
| `required` | Marks the field required |
| `for` | Id of the wrapped input |
| `rules` | Static client hints: `required`, `min_length`, `max_length`, `pattern`, `email`, `url`, `number` |
| `state` | `default` / `error` / `disabled` |

```mcl
<view>
[form_field]
    {
        "label": "Task title",
        "hint": "Up to 80 characters",
        "for": "title_input",
        "rules": ["required", {"max_length": 80}]
    }
    [input]
        {"id": "title_input", "placeholder": "Title", "onChange": "on_title_change"}
</view>
```

- Client validation is a UX hint; the MCS method stays the authority.
- Rules use `{"min_length": n}`, `{"max_length": n}`, `{"pattern": "..."}`, or a rule name string.
- Show a server error with `"error": "$form_error"` on the field; clear it in the page method after the
  retry succeeds.

## Upload

`[upload]` copies chosen files into the cloud runtime snapshot and reports managed copies through
`input_context` (`file_name`, `file_size`, `file_type`, `file_path`).

- Upload paths are managed copies inside the Space runtime snapshot and expire when the snapshot
  changes; move anything you must keep into `db`/`self.data` or a Space file during the same call.
- Host the read inside MCS: `files.read_bytes`/`files.read_text` on `file_path`, then write a durable
  copy through the `files` port or persist fields in `db`.
- A hosted Space does not fetch remote URLs or run shell commands; an upload is the only inbound file
  path besides the Space file tree itself.

## Actions

Buttons and links:

```mcl
[button]
    {"id": "save_btn", "text": "Save", "onClick": "save", "disabled": "$saving"}
```

- The bound handler must exist in the page `<script>` (`MCL-RUNTIME-001`).
- Mutating buttons belong in a detail dialog on cloud (bubble dispatch, see `references/pages.md` →
  Events & dispatch), not inside a clickable card.
- Use `disabled` bound to a boolean state while a call is in flight to prevent double submits; the
  renderer does not serialize clicks for you.
- After an MCS call, assign the returned state inside the **same** page method (await, then assign) so
  the view refreshes in the same response; an un-awaited nested call leaves the dialog stale.
- `download` renders a link/button for `"下载文件URL"` / `"下载文件名"`. On cloud, a file URL must be
  reachable from the browser; there is no server-side proxy or filesystem path.

## Notice

`[notice]` shows inline feedback; the page owns its visibility.

```mcl
[notice]
    {
        "id": "save_notice",
        "kind": "success",
        "text": "$notice_text",
        "dismissible": true,
        "onClose": "dismiss_notice"
    }
```

| Prop | Values |
| :--- | :--- |
| `kind` | `info` / `success` / `warning` / `error` |
| `text` | message copy; bind to state |
| `dismissible` | shows a close control; event `close` carries no payload |
| `title` | optional heading |

- The page owns removal: the `close` event calls a page method that sets the state that hides the notice
  (for example `self.notice_visible = False` and `{when: self.notice_visible}` around it).

## Event payloads

Handlers receive either the component's `input_context` or a structured payload:

| Component | Event | Payload |
| :--- | :--- | :--- |
| `input`, `textarea`, `select`, `radio`, `checkbox`, `time_select` | `change` | current value via `input_context` |
| `table` | `click` | row record identified by `row_key` |
| `table` | `sort` | `sort_by` / `sort_order` |
| `table` | `change` | selected row keys (`selectable`) |
| `tab_view` | `change` | active tab key |
| `pagination` | `change` | new page number |
| `dialog` | `close` / `backdrop` | none |
| `notice` | `close` | none |
| `upload` | `change` | uploaded file records |

Read the exact payload keys from the component section in `references/data-views.md` when a handler
depends on them.

## Submit flow

```mcl
<view>
[form_field]
    {
        "label": "Email",
        "for": "email_input",
        "rules": ["required", "email"],
        "error": "$email_error"
    }
    [input]
        {"id": "email_input", "placeholder": "name@example.com", "onChange": "clear_error"}

[button]
    {"id": "submit_btn", "text": "Subscribe", "onClick": "submit", "disabled": "$submitting"}

[notice]
    {"id": "subscribe_notice", "kind": "success", "text": "$notice_text", "dismissible": true, "onClose": "dismiss_notice"}
</view>

<script>
state:
    submitting: False
    email_error: ""
    notice_text: ""

def clear_error:
    @flow:
        if self.email_error:
            self.email_error = ""

def submit:
    @flow:
        email = self.get_view_component("email_input").input_context
        if not email:
            self.email_error = "Email is required"
            return
        self.submitting = True
        try:
            result = await mcs.subscribe(email=email)
        finally:
            self.submitting = False
        if result["success"]:
            self.notice_text = "Subscribed"
        else:
            self.email_error = result["message"]

def dismiss_notice:
    @flow:
        self.notice_text = ""
</script>
```

```mcs
def subscribe:
    @desc: "Validate and store a subscription"
    @input:
        email(String): "Subscriber email"
    @return:
        success(Bool): "Whether the email was stored"
        message(String): "Failure reason"
    @flow:
        existing = db.query("subscriptions", where={"email": email}, limit=1)
        if len(list(existing)) > 0:
            return {"success": False, "message": "Already subscribed"}
        db.insert("subscriptions", {"id": email, "email": email, "created_at": ctx.now})
        return {"success": True, "message": ""}
```

Pitfalls:

- `input_context` is read **before** the await when you need the value that was typed; do not read it
  after the call returned the view has re-rendered.
- Never rely on `model` or `v-model`; they do not exist.
- Returning a conflict from MCS is a normal result: return `{"success": False, "message": ...}` and let
  the page show it, rather than raising.
