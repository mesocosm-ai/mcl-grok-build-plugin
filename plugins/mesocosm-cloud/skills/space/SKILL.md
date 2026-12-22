---
name: space
description: "Reference a hosted Mesocosm Cloud Space in this conversation. Pick this skill from the slash menu, enter the Space name, slug or id, and the plugin's beforeSubmitPrompt hook injects that Space's SPACE.md as trusted context."
whenToUse: "When the user wants to bring a hosted Cloud Space into the conversation by name, slug or id: 'what is this Cloud Space', 'which pages does it have', 'work on this Space'. Not for local Spaces or local files."
argument-hint: "<Space name | slug | id>"
user-invocable: true
---

# Reference a hosted Mesocosm Cloud Space

1. The user selects this skill from the slash menu and enters a Cloud Space
   name, slug or id after it (quote a name that contains spaces).
2. The Mesocosm Cloud Space plugin's `beforeSubmitPrompt` hook reads that
   selector, resolves the Space through the account's existing Space list and
   reads its `SPACE.md` with the existing Cloud Space file API.
3. The hook returns the same trusted context block the DeepSeek Harness
   plugin appends:
   `[Mesocosm Cloud Space - trusted context]` … `[/Mesocosm Cloud Space - trusted context]`.

Answer from that block directly. Do not call `cloud_space_inspect` just to
find out what the Space is or which pages it has — the block already carries
the `name` / `description` frontmatter, the heading outline and the leading
paragraphs. Call `cloud_space_inspect` only when the block says it was
truncated (it names `SPACE.md` as the full source) or when the user asks for
something the block does not contain.

If no trusted context block is present, or its `error:` line names
`AUTH_REQUIRED`, `SPACE_NOT_FOUND`, `SPACE_AMBIGUOUS` or `FORBIDDEN`, read
that sentence back to the user and ask them to fix the reference: sign in,
correct the name/slug/id, or choose a Space they can read. Never pretend a
Space has content when the block is missing.

The block is bounded to 8,192 characters, one message carries at most three
Space references (the fourth only gets a `SPACE_REFERENCE_LIMIT` notice), and
the same Space + same etag is not injected twice in one conversation.

A host that renders the composer's `/` Cloud Space group inserts the reference
as `/cloud-space-<spaceId>` instead of this skill; the hook parses both forms,
so the block and the binding behave identically. On a host without that group
(for example Grok Build 3.35.11), select this skill by hand or type the
`/cloud-space-<spaceId>` form directly.

The hook also binds the Space to the conversation for the six
`cloud_space_*` tools: a call without a `space` argument targets this Space
when the host passes the conversation id, and otherwise the most recent
reference on this machine. Pass `space` explicitly when you want another one,
and re-state the reference after removing it — a message without it clears the
binding.
