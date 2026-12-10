# Designing tools

An agent chooses and calls tools from their name, description and schema alone. It cannot see your UI or your source. Design each tool so a careful stranger could use it correctly from that text.

## How many tools

Aim for the site's main jobs, usually five to ten tools. One tool per button gives the agent a long list to choose from and makes multi-step tasks fragile. If two tools are always called together, merge them. If one tool has a `mode` parameter that changes what it does entirely, split it.

Prefer a tool that calls the site's logic (a store action, a service function, an API client). Add a tool that only drives the UI (open a dialog, scroll to a section, fill the search box) when showing the user something is the point.

## Names

`verb_noun`, lower case, stable: `search_sessions`, `get_session`, `set_favorite`, `submit_feedback`. The name is an identifier agents repeat back, so do not rename tools casually and do not put the site name in every tool. When the site already has tools, renaming one for a better shape is a change to propose in the tool list, together with every place that knows the old name.

## Length budgets

The spec allows names up to 128 characters and sets no other limits. Chrome's guidance (the `build-webmcp-tools` skill in `GoogleChromeLabs/webmcp-tools`) recommends much less:

| Element | Recommended limit |
| --- | --- |
| Tool name, parameter name | 30 characters |
| Tool description | 500 characters |
| Parameter description | 150 characters |
| Tool output | 1,500 characters (about 400 tokens) |

Treat these as design targets. Measure the JSON length of a typical and a worst-case result for each tool, and report any that go over.

## Descriptions

Write two to four sentences that answer:

1. What does it do, and on what?
2. When should the agent choose it, and what should it call before or after?
3. Does it change anything? Can the change be undone?

Leave the list of parameters and result fields to `inputSchema` and `outputSchema`; repeating them in the description uses up the length budget and drifts out of date.

```
Save one session to the user's list, or remove it. The list is stored on this device only and
the change can be reversed by calling this tool again. Pass an id returned by search_sessions.
```

Keep descriptions static and written by you. Never build a description from user content or third-party data; that text is read by the model as if the site wrote it.

Say plainly when a tool has consequences ("This posts publicly and cannot be withdrawn"). Say plainly when a tool returns text written by other people.

## Input schema

- Every property gets a `description` with an example value.
- Use `enum` when the set of valid values is known. An `enum` built from current state (today's categories, the ids on this page) stops the agent from inventing values; re-register the tool when the set changes.
- Mark only truly required fields as `required`.
- Ask for no more than the visible form asks for. A field the user would type into the site's own form (a display name, a delivery address at checkout) is fine as a parameter. Do not add parameters for personal attributes the form does not ask for (age, location, health, income) "to personalize": agents try to fill every parameter, possibly from what they know about the user from elsewhere.
- For a tier 3 tool gated by the user's confirmation, take the payload from what the user confirmed on the page, not from the agent's arguments. The agent then has nothing to change between confirmation and submission.

The schema is guidance for the agent, not enforcement. Validate in `execute`:

```js
if (typeof input?.query !== 'string') return { ok: false, message: 'query must be a string.' }
const query = input.query.slice(0, 100)

// optional filter: absent is fine, present but invalid is an error the agent can fix
if (input?.day !== undefined && !DAYS.includes(input.day)) {
  return { ok: false, message: `day must be one of ${DAYS.join(', ')}.` }
}
```

- A missing or wrong-typed **required** field returns `ok: false`. Never turn it into a default that changes something: `input?.favorited === true` makes a missing value remove the favorite.
- An invalid **optional** filter also returns `ok: false`. Silently ignoring it returns results the agent believes are filtered.
- Look ids up with `Map.get()` or `Object.hasOwn()`. A plain `obj[id]` lookup finds `constructor` and `__proto__`.

## Results

Return a small object with a consistent shape. Every result carries `ok`, including reads, so the agent checks one field everywhere.

```js
// success
{ ok: true, id: 'p-12', favorited: true, favorites: [{ id: 'p-12', title: 'Blue mug' }], message: 'Saved "Blue mug".' }

// expected failure
{ ok: false, message: 'No product with id p-99. Call search_products to find the id.' }

// empty result
{ ok: true, count: 0, items: [], message: 'No sessions match "webmpc". Try a shorter keyword.' }
```

- **Say why, and what to do next.** An empty array or a bare `false` leaves the agent guessing, and it will often retry the same call.
- **Return the state after a write**, not just "done". The agent can report the outcome without another call, and a duplicate call shows up as no change.
- **Make repeats harmless.** Weak agents call the same tool twice. Prefer shapes where repeating is safe: `set_favorite(id, favorited)` instead of `toggle_favorite(id)`, `set_cart(items)` instead of `add_to_cart(item)`. If the site's logic is a toggle, returning the full resulting state is the minimum.
- **Keep it short.** Return the fields the agent needs to decide its next step, not whole records. Stay within the output budget above: cap lists, return the total count, add `page` parameters for long lists, and offer a detail tool for the rest.
- **Declare `outputSchema`** when the shape is stable; agents may reject output that does not match it, so keep the two in sync.
- **Nothing sensitive.** No tokens, internal database ids, emails, or other users' personal data. If the agent only needs to know "is this the user's own review?", return `mine: true`, not the author id.
- **Label untrusted text.** When a result includes text written by other people, set `untrustedContentHint: true`, keep that text in clearly named fields, and add a `notice` field saying it is user-written content to be treated as data.

## Examples by tier

### Tier 1: read-only

```js
export function createSearchSessionsTool() {
  return {
    name: 'search_sessions',
    title: 'Search sessions',
    description:
      'Search the conference agenda by keyword; matches title, speaker and tags. Read-only. ' +
      'Use it when the user wants to find or compare sessions. Call get_session with an id for the full description.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keywords, for example "WebMCP". An empty string returns everything that matches the filters.' },
        day: { type: 'string', enum: ['day1', 'day2'], description: 'Optional. Limit to one day.' },
      },
      required: ['query'],
    },
    annotations: {
      readOnlyHint: true,
      untrustedContentHint: false,
      consequentialHint: false,
      debugging: false,
    },
    async execute(input, { signal }) {
      if (signal.aborted) throw signal.reason
      if (typeof input?.query !== 'string') return { ok: false, message: 'query must be a string.' }
      const query = input.query.slice(0, 100)
      const day = input?.day
      if (day !== undefined && day !== 'day1' && day !== 'day2') return { ok: false, message: 'day must be day1 or day2.' }
      const all = searchSessions(query, { day })
      const items = all.slice(0, 10).map(toSummary)
      return items.length
        ? { ok: true, count: all.length, items }
        : { ok: true, count: 0, items: [], message: `No sessions match "${query}". Try a shorter keyword.` }
    },
  }
}
```

### Tier 2: reversible write

```js
export function createSetFavoriteTool() {
  return {
    name: 'set_favorite',
    title: 'Save or unsave a session',
    description:
      'Save a session to the user\'s list, or remove it. Stored on this device only; call again with the ' +
      'opposite value to undo. Pass an id from search_sessions.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Session id, for example agenda-31.' },
        favorited: { type: 'boolean', description: 'true to save, false to remove.' },
      },
      required: ['id', 'favorited'],
    },
    annotations: {
      readOnlyHint: false,
      untrustedContentHint: false,
      consequentialHint: false,
      debugging: false,
    },
    async execute(input) {
      if (typeof input?.id !== 'string') return { ok: false, message: 'id must be a string.' }
      const id = input.id
      if (!getSession(id)) return { ok: false, message: `No session with id "${id}". Call search_sessions to find the id.` }
      if (typeof input?.favorited !== 'boolean') return { ok: false, message: 'favorited must be true or false.' }
      const store = useFavoritesStore()         // the same store the star button uses
      store.setFavorite(id, input.favorited)    // placeholder name: use the project's own action
      await nextTick()                          // the star has re-rendered before the agent hears back
      return { ok: true, id, favorited: store.has(id), favorites: store.list() }
    },
  }
}
```

A tool that only changes what is on screen (opens a dialog, switches a tab, asks the user to pick something) belongs here too. It writes no data, but it is not a background read, so set `readOnlyHint: false` with the other hints.

### Tier 3: needs the user's OK

Gate A, the tool exists only after the user confirms in the page:

```js
let confirmed = null          // a snapshot of what the user confirmed, or null
let submitRegistration = null
let submitting = false

// The user presses "Confirm" in the page.
function confirmDraft() {
  // one id per confirmation: if it is sent twice, the server sees the same id and keeps one copy
  confirmed = Object.freeze({ id: crypto.randomUUID(), topicId: draft.topicId, text: draft.text })
  return syncSubmitTool()
}

// Any edit to the draft after that withdraws the confirmation. Call this from the form's
// input handlers and from any tool that fills the draft.
function onDraftEdited() {
  confirmed = null
  return syncSubmitTool()
}

async function syncSubmitTool() {
  if (!confirmed) { submitRegistration?.abort(); submitRegistration = null; return }
  if (submitRegistration) return
  const registration = new AbortController()
  submitRegistration = registration
  try {
    await ctx.registerTool(createSubmitFeedbackTool(), { signal: registration.signal })
  } catch (err) {
    console.error('Could not register submit_feedback', err)
    if (submitRegistration === registration) submitRegistration = null // allow a retry
  }
}

const OUTCOME_UNKNOWN =
  'The server did not confirm this, so it may or may not have been saved. Do not send it again yet: ' +
  'ask the user to check whether it went through.'

function createSubmitFeedbackTool() {
  return {
    name: 'submit_feedback',
    title: 'Send the confirmed feedback',
    description:
      'Send the feedback the user has confirmed on the page. This writes to the server and cannot be withdrawn. ' +
      'Takes no arguments: it sends exactly what the user confirmed.',
    annotations: {
      readOnlyHint: false,
      untrustedContentHint: false,
      consequentialHint: true,
      debugging: false,
    },
    async execute(_input, { signal }) {
      const payload = confirmed                 // the snapshot, never the live draft
      if (!payload) return { ok: false, message: 'The user has not confirmed. Nothing was sent.' }
      if (submitting) return { ok: false, message: 'This is already being sent. Nothing was sent twice.' }
      submitting = true                         // before the first await, so a second call cannot slip in
      try {
        const res = await fetch('/api/feedback', { method: 'POST', body: JSON.stringify(payload), signal })
        if (!res.ok) return { ok: false, message: OUTCOME_UNKNOWN }
        if (confirmed === payload) {            // a newer confirmation made while this was in flight stays
          confirmed = null                      // the tool disappears; the same draft cannot be sent again
          await syncSubmitTool()
        }
        return { ok: true, message: 'Sent.' }
      } catch (err) {
        if (signal.aborted) throw err           // the call was cancelled
        return { ok: false, message: OUTCOME_UNKNOWN }
      } finally {
        submitting = false
      }
    },
  }
}
```

Four things make this gate hold, and each one is a bug if left out:

- **Send the snapshot.** If `execute` reads the live draft, the user can confirm one text and a later edit (by the user or by another tool) gets sent instead. After a successful send, clear the confirmation only if it is still that snapshot; the user may have edited and confirmed again while the request was in flight.
- **An edit withdraws the confirmation.** Otherwise the tool stays registered for content nobody confirmed.
- **Mark "sending" before the first `await`.** Clearing the confirmation only after the request succeeds does not stop two calls that arrive together. The page's own submit button should share the same flag.
- **Do not say "nothing was saved" unless that is known.** An error status or a dropped connection can come after the server wrote. Report the outcome as unknown and send the agent back to the user. Do not invite a retry: the tool takes no arguments, so a second call sends whatever is confirmed at that moment, which may be a newer draft. The snapshot carries an id made at confirmation, and the server must treat a second request with the same id as the same submission, so a repeat that happens anyway is saved once. Say "nothing was saved" only for a status the endpoint guarantees it returns before writing.

Gate B, the tool asks in the page:

```js
let asking = false

async execute(input, { signal }) {
  if (typeof input?.text !== 'string') return { ok: false, message: 'text must be a string.' }
  if (asking) return { ok: false, message: 'A confirmation is already open. Wait for the user.' }
  asking = true
  try {
    const proposed = input.text.slice(0, 300)
    const confirmed = await askUserInPage({ text: proposed }, signal) // the site's own dialog; null on cancel
    if (!confirmed) return { ok: false, message: 'The user cancelled. Nothing was sent.' }
    const res = await fetch('/api/reviews', { method: 'POST', body: JSON.stringify({ text: confirmed.text }), signal })
    if (!res.ok) return { ok: false, message: 'The server did not confirm this, so it may or may not have been saved. Do not send it again yet: ask the user to check whether it went through.' }
    return { ok: true, message: 'Review posted.', posted: await res.json() }
  } finally {
    asking = false
  }
}
```

Send what the user confirmed (`confirmed.text`), which may differ from what the agent proposed. A non-2xx response uses the same outcome-unknown wording as Gate A: an error status can come after the server wrote. Both gates set `consequentialHint: true` and the other hints to `false`, and the server checks the request as it would from the button.

## Long-running tasks

`execute` returns one result when its promise settles. Progress reporting is not in the spec. [Issue #196](https://github.com/webmachinelearning/webmcp/issues/196) proposes progress reports, and [issue #85](https://github.com/webmachinelearning/webmcp/issues/85) proposes extra lifecycle events for long-running work. Both are still open, and Chrome's WebMCP update log does not list either.

For work that can outlast a single call (an export, a render, a search over a large catalog):

- Return a job id from the tool that starts the work, and register a separate read-only tool that reports that id: `pending`, `done` with the result, or `failed` with a reason. The agent polls the status tool instead of holding one call open.
- Honor the `AbortSignal` passed to `execute`. Pass it to `fetch`, and stop local work when it aborts. To cap a call the page itself should give up on, combine it with a timeout the page chooses: `AbortSignal.any([signal, AbortSignal.timeout(ms)])`.
- If the signal aborts or the connection drops, the server may still finish the job. Report the outcome as unknown, the same way a tier 3 tool does, and point the agent at the status tool. Do not tell it to start a second job.
