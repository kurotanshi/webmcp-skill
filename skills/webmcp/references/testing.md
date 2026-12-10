# Testing and verifying tools

Three levels, cheapest first. Do the first one always; do the others when a browser is available.

## 1. Unit tests with the polyfill

`@w3c/webmcp-polyfill` implements `document.modelContext` in JavaScript, so tools can be registered and called in jsdom with no browser flag. The example uses Vitest; the same steps work in Jest.

```sh
npm i -D @w3c/webmcp-polyfill vitest jsdom
```

```ts
// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest'
import { installWebMCP } from '@w3c/webmcp-polyfill'
import { createSearchTool } from '../src/tools/search'
import { createSetFavoriteTool } from '../src/tools/setFavorite'
import { useFavoritesStore } from '../src/stores/favorites'

// jsdom is not a secure context by default, and the polyfill refuses to install without one
Object.defineProperty(window, 'isSecureContext', { value: true })
installWebMCP()

async function call(name: string, input: Record<string, unknown> = {}) {
  const ctx = document.modelContext!
  const tool = (await ctx.getTools()).find((t) => t.name === name)
  if (!tool) throw new Error(`${name} is not registered`)
  return JSON.parse(await ctx.executeTool(tool, input)) // executeTool resolves to a JSON string
}

describe('WebMCP tools', () => {
  beforeAll(async () => {
    // set up whatever the tools depend on (a store, fixtures), then register
    await document.modelContext!.registerTool(createSearchTool())
    await document.modelContext!.registerTool(createSetFavoriteTool())
  })

  it('search returns matches in the documented shape', async () => {
    const result = await call('search', { query: 'mug' })   // the fixtures hold 12 mugs; the tool returns 10 at a time
    expect(result.ok).toBe(true)
    expect(result.count).toBe(12)                           // every match, not only this page
    expect(result.items).toHaveLength(10)
  })

  it('an empty search explains itself', async () => {
    const result = await call('search', { query: 'zzzz-no-such-thing' })
    expect(result.count).toBe(0)
    expect(result.message).toBeTruthy()
  })

  it('a bad id returns a reason instead of throwing', async () => {
    const result = await call('set_favorite', { id: 'nope', favorited: true })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('search')
  })

  it('a missing or wrong-typed value changes nothing', async () => {
    await call('set_favorite', { id: 'p-1', favorited: true })           // a valid id that is saved
    const missing = await call('set_favorite', { id: 'p-1' })
    const asString = await call('set_favorite', { id: 'p-1', favorited: 'true' })
    expect(missing.ok).toBe(false)
    expect(asString.ok).toBe(false)
    expect(useFavoritesStore().has('p-1')).toBe(true)                    // still saved
  })

  it('a write can be undone and reports the state after each call', async () => {
    const on = await call('set_favorite', { id: 'p-1', favorited: true })
    const off = await call('set_favorite', { id: 'p-1', favorited: false })
    expect(on.favorited).toBe(true)
    expect(off.favorited).toBe(false)
  })
})
```

What to cover for every tool:

- It registers (a failed `registerTool()` fails the test).
- A valid call returns the documented shape.
- Missing fields and wrong types return `ok: false` with a message; nothing throws and nothing changes. Test each bad field on its own, with every other field valid, or one failing check hides a missing one.
- An empty result carries a message.

For write tools, also check that the shared state changed (read the store, not only the tool's return value) and that a repeated call is harmless.

For tier 3 tools, test the gate:

```ts
// same file as above, with afterEach and vi added to the vitest import
const names = async () => (await document.modelContext!.getTools()).map((t) => t.name)

afterEach(async () => {
  vi.unstubAllGlobals()
  editCartInPage()                          // withdraw whatever the test left confirmed
  await vi.waitFor(async () => expect(await names()).not.toContain('submit_order'))
})

it('submit_order does not exist until the user confirms', async () => {
  expect(await names()).not.toContain('submit_order')
  confirmCartInPage()                       // whatever the user's action does
  await vi.waitFor(async () => expect(await names()).toContain('submit_order'))
})

it('editing after confirming withdraws the tool', async () => {
  confirmCartInPage()
  await vi.waitFor(async () => expect(await names()).toContain('submit_order'))
  editCartInPage()
  await vi.waitFor(async () => expect(await names()).not.toContain('submit_order'))
})

it('two calls together send one request, with what the user confirmed', async () => {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
  confirmCartInPage()
  await vi.waitFor(async () => expect(await names()).toContain('submit_order'))
  const results = await Promise.allSettled([call('submit_order'), call('submit_order')])
  const sent = results.filter((r) => r.status === 'fulfilled' && r.value.ok)
  expect(sent).toHaveLength(1) // the other call returns ok: false, or fails because the tool is already gone
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual(confirmedCartSnapshot)
})

it('a request that finishes late leaves a newer confirmation alone', async () => {
  let respond!: (res: Response) => void
  const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { respond = resolve }))
  vi.stubGlobal('fetch', fetchMock)
  confirmCartInPage()
  await vi.waitFor(async () => expect(await names()).toContain('submit_order'))
  const first = call('submit_order')        // A is in flight
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  editCartInPage()
  confirmCartInPage()                       // the user confirms B before A comes back
  await vi.waitFor(async () => expect(await names()).toContain('submit_order'))
  respond(new Response('{}', { status: 200 }))
  expect((await first).ok).toBe(true)
  expect(await names()).toContain('submit_order') // B can still be sent
})
```

Each test file gets its own jsdom, so registrations do not leak between files. Within a file, register once in `beforeAll`, or pass an `AbortSignal` and abort it in `afterEach`; registering the same name twice rejects.

When a test fails with `OperationError: Tool execution failed.`, the tool threw and the polyfill hid the message. Call the factory's `execute()` directly (`createSetFavoriteTool().execute({ ... }, { signal: new AbortController().signal })`) to see the real exception.

The polyfill follows the spec but is not the browser. These notes were re-run against version 0.2.2 and still hold. One difference seen there: error messages from a throwing `execute` are replaced by a generic one (`OperationError: Tool execution failed.`). The same version also rejects a description that is only ASCII whitespace; the spec text at commit `818b5c0` only requires an empty description to reject. Passing polyfill tests show the tool logic is right; they do not show that a given browser agent can see or use the tools.

## 2. In a real browser

Requirements: a Chromium build with WebMCP enabled (`chrome://flags/#enable-webmcp-testing`, or an origin trial token on the site) and a secure context (HTTPS or `localhost`).

From the DevTools console, or from an automation tool that can evaluate script in the page:

```js
const ctx = document.modelContext
const tools = await ctx.getTools()
console.table(tools.map((t) => ({
  name: t.name,
  readOnly: t.annotations?.readOnlyHint,
  untrusted: t.annotations?.untrustedContentHint,
  consequential: t.annotations?.consequentialHint,
})))

const tool = tools.find((t) => t.name === 'set_favorite')
JSON.parse(await ctx.executeTool(tool, { id: 'p-1', favorited: true }))
```

Check, for each tool:

1. It appears in the list with the annotations you intended.
2. Calling it changes what is on screen (the star fills in, the cart count goes up) without a reload. This is the proof that the tool and the UI share state.
3. A tier 3 tool is missing before the user's action, or its confirmation dialog appears and cancelling returns `ok: false`.
4. Reload with the flag off (or in another browser): no console errors, the site behaves as before.

Chrome DevTools also lists registered tools under **Application → WebMCP**, where you can inspect each schema and try a call. The [Model Context Tool Inspector](https://github.com/beaufortfrancois/model-context-tool-inspector) extension inspects, monitors and executes the page's tools by hand or with Gemini. Chrome's WebMCP documentation points at the same extension. It is separate from the browser's built-in agent.

If the session has a browser automation tool (Chrome DevTools MCP, Playwright), use it to run the snippet above and take a screenshot before and after a write, and include both in the report.

## 3. With an agent

The real test is a model choosing tools from their descriptions. If the user has an agent that supports WebMCP, or the site has an in-page assistant, try three to five tasks phrased the way a visitor would say them ("find the afternoon talks about testing and save the first one") and watch which tools are called and with what arguments. Wrong tool choices and repeated calls usually point to a description or result that needs rewording, not to a bug in `execute`.

Agent support varies by browser and changes often. Do not tell the user their tools "work in ChatGPT / Gemini / Claude" unless that was tested; point them to <https://github.com/webmachinelearning/webmcp/blob/main/implementation-status.md>.
