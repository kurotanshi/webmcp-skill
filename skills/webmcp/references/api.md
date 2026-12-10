# WebMCP API reference

Checked on 2026-12-10 against the spec source (`webmachinelearning/webmcp`, `index.bs`, main branch at commit `818b5c0`, 2026-12-08). Behaviors marked *(polyfill-tested)* were run against `@w3c/webmcp-polyfill` 0.2.2. The API is still changing; if the current spec disagrees with this file, follow the spec.

- Spec: <https://webmachinelearning.github.io/webmcp/>
- Chrome documentation: <https://developer.chrome.com/docs/ai/webmcp>, and the per-version change log: <https://developer.chrome.com/docs/ai/webmcp/updates>
- Implementation status per browser: <https://github.com/webmachinelearning/webmcp/blob/main/implementation-status.md>

## Contents

- [The interface](#the-interface)
- [Feature detection and the polyfill](#feature-detection-and-the-polyfill)
- [Registering a tool](#registering-a-tool)
- [When registerTool rejects](#when-registertool-rejects)
- [The execute callback](#the-execute-callback)
- [Unregistering and the two AbortSignals](#unregistering-and-the-two-abortsignals)
- [Telling agents when tools are ready](#telling-agents-when-tools-are-ready)
- [Reading and calling tools from the page](#reading-and-calling-tools-from-the-page)
- [Events](#events)
- [Frames and origins](#frames-and-origins)
- [TypeScript](#typescript)
- [Pitfalls](#pitfalls)

## The interface

```webidl
partial interface Document {
  [SecureContext, SameObject] readonly attribute ModelContext modelContext;
};

interface ModelContext : EventTarget {
  Promise<undefined> registerTool(ModelContextTool tool, optional ModelContextRegisterToolOptions options = {});
  undefined waitForToolsUntil(Promise<any> promise);
  Promise<sequence<Tool>> getTools(optional ModelContextGetToolOptions options = {});
  Promise<DOMString> executeTool(Tool tool, optional object inputObject, optional ModelContextExecuteToolOptions options = {});
  attribute EventHandler ontoolchange;
  attribute EventHandler ontoolactivated;
  attribute EventHandler ontoolcancel;
};

dictionary ModelContextTool {
  required DOMString name;
  USVString title;
  required DOMString description;
  object inputSchema;
  object outputSchema;
  required ToolExecuteCallback execute;
  ToolAnnotations annotations;
};

dictionary ToolAnnotations {
  boolean readOnlyHint = false;
  boolean untrustedContentHint = false;
  boolean consequentialHint = false;
  boolean debugging = false;
};

callback ToolExecuteCallback = Promise<any> (object inputObject, ToolExecuteCallbackOptions options);
dictionary ToolExecuteCallbackOptions { required AbortSignal signal; };

dictionary ModelContextRegisterToolOptions {
  sequence<USVString> exposedTo = [];
  AbortSignal signal;
};
```

Only available in secure contexts (HTTPS or localhost).

## Feature detection and the polyfill

Native support is behind an origin trial or a flag, so most visitors' browsers have no `document.modelContext`. Decide with the user which of these the site wants:

- **Native only.** Register tools when `document.modelContext` exists, do nothing otherwise. No extra bytes for other visitors. Unit tests can still install the polyfill.
- **Polyfill when missing.** Needed when the page itself reads or calls tools (an in-page assistant, a tool inspector) in browsers without native support.

```js
export async function ensureModelContext() {
  if (typeof document === 'undefined' || !window.isSecureContext) return null
  if (!('modelContext' in document)) {
    try {
      await import('@w3c/webmcp-polyfill/auto') // skip this block for native-only
    } catch (err) {
      console.warn('Could not load the WebMCP polyfill', err)
    }
  }
  return document.modelContext ?? null
}
```

The polyfill never replaces a native `document.modelContext`. It lets the page register and call tools; it does **not** make the tools visible to a browser's built-in agent. For real visitors' browsers to enable the native API, the site owner registers for the origin trial (<https://developer.chrome.com/origintrials/>) and serves the token in a `<meta http-equiv="origin-trial">` tag or an `Origin-Trial` header.

Every caller must handle `null`: no context means no tools, and the site carries on as usual.

## Registering a tool

```js
const registration = new AbortController()

await ctx.registerTool(
  {
    name: 'search_products',
    title: 'Search products',
    description: 'Search the catalog by keyword. Read-only. Returns up to 10 matches with id, title and price.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Keywords, for example "blue mug".' } },
      required: ['query'],
    },
    annotations: {
      readOnlyHint: true,
      untrustedContentHint: false,
      consequentialHint: false,
      debugging: false,
    },
    async execute(input, { signal }) {
      if (typeof input?.query !== 'string') return { ok: false, message: 'query must be a string.' }
      const all = catalog.search(input.query.slice(0, 100))
      return { ok: true, count: all.length, items: all.slice(0, 10) }
    },
  },
  { signal: registration.signal },
)
```

- `registerTool()` resolves to `undefined`. It does not return the tool.
- `name`: 1 to 128 characters, only ASCII letters, digits, `_`, `-` and `.`. That is the spec's limit; see `tool-design.md` for the much shorter lengths Chrome recommends.
- `title` is for display in browser UI; localize it. `description` is for the model.
- `inputSchema` and `outputSchema` are JSON Schema values. `registerTool()` runs the spec's "serialize a JavaScript object to a JSON object string" step on each one ([PR #410](https://github.com/webmachinelearning/webmcp/pull/410)). The JSON text must parse back to an object or an array. A `toJSON()` that returns a primitive (`1`, a string, `null`) makes `registerTool()` reject with `TypeError` *(polyfill-tested)*. So does a `toJSON()` that returns `undefined`, or a cycle, because `JSON.stringify` produced no JSON text. An array passes that check. Prefer a schema object anyway.
- `executeTool()` runs the same step on its input. Omitting the input is fine: the spec substitutes `{}`. An array is accepted. A `toJSON()` that returns a primitive rejects with `TypeError` *(polyfill-tested)*.
- Annotations are hints. The browser does not enforce them. Pass an `annotations` object and set every hint to `true` or `false`: `readOnlyHint`, `untrustedContentHint`, `consequentialHint`, `debugging`. The IDL still defaults an omitted member to `false`, so a tool that sets only the true ones is reported as the rest being `false` *(polyfill-tested)*. [Issue #53](https://github.com/webmachinelearning/webmcp/issues/53) leans toward a tri-state (unset, true, false), and open [PR #407](https://github.com/webmachinelearning/webmcp/pull/407) proposes dropping those defaults. An agent may treat an unset hint as unknown. An explicit `false` stays a claim either way.

## When registerTool rejects

| Cause | Rejection |
| --- | --- |
| A tool with the same name is already registered in this document | `InvalidStateError` *(polyfill-tested)* |
| Empty name, name over 128 characters or with other characters | `InvalidStateError` *(polyfill-tested)* |
| Empty description | `InvalidStateError` *(polyfill-tested)* |
| Document not fully active (for example a detached iframe) | `InvalidStateError` |
| The `tools` permissions policy blocks this document | `NotAllowedError` |
| The signal passed in is already aborted | the signal's abort reason *(polyfill-tested)* |
| An `exposedTo` entry is not a valid, potentially trustworthy origin | `SecurityError` |
| A schema serializes to a primitive, or cannot be serialized | `TypeError` *(polyfill-tested)* |

Always handle the rejection. A duplicate-name rejection on a name you own is worth logging loudly: either your own code registered twice (a component mounted twice, hot reload) or another script on the page took the name first.

An empty description rejects with `InvalidStateError`. Polyfill 0.2.2 also rejects a description made only of ASCII whitespace, with that same error *(polyfill-tested)*. The spec text at `818b5c0` only names the empty string.

## The execute callback

`execute(input, { signal })` is called when an agent uses the tool.

- `input` is whatever the caller sent. It is **not validated against `inputSchema`** before your code runs *(polyfill-tested: an object that does not match the schema is passed through)*. When the caller sends nothing, you get `{}`.
- Return a JSON-serializable object. The agent receives it as a JSON string.
- If `execute` throws or rejects, the caller sees a generic failure; in the polyfill the original message is dropped *(polyfill-tested: `OperationError: Tool execution failed.`)*. This is why expected failures should be returned as data (`{ ok: false, message }`), not thrown.
- Returning `undefined` fails as an unserializable result *(polyfill-tested)*. Always return an object.
- `signal` aborts when this one call is cancelled. Pass it to `fetch` and check it before slow or irreversible work.

## Unregistering and the two AbortSignals

There is no `unregisterTool()`. Abort the signal you passed to `registerTool()`.

Two different signals are in play:

| Signal | Passed to | Controls |
| --- | --- | --- |
| Registration signal | `registerTool(tool, { signal })` | Whether the tool exists. Abort to unregister. |
| Execution signal | `execute(input, { signal })` | Whether this one call is still wanted. |

Aborting the registration does not stop a call that is already running. After an abort the same name can be registered again *(polyfill-tested)*.

To change a tool (new description, a new `enum` built from current state), abort the old registration and register again.

## Telling agents when tools are ready

A page that registers tools asynchronously (after loading data, after login) can tell agents to wait:

```js
const ready = registerAll(ctx, [searchTool, favoriteTool], signal) // in frameworks.md; logs each rejection
ctx.waitForToolsUntil?.(ready)
```

`waitForToolsUntil()` is synchronous and can be called more than once; the page counts as ready when every promise passed in has settled, or after a browser-defined timeout. Chrome's current timeout is 10 seconds (<https://developer.chrome.com/docs/ai/webmcp/updates>). It is newer than the rest of the API, so call it with `?.`.

On a full page load, an agent cannot tell whether the page will call `waitForToolsUntil()`. The cutoff for that first wait is still open ([issue #328](https://github.com/webmachinelearning/webmcp/issues/328)): when `<head>` finishes parsing, or at `DOMContentLoaded`. The spec does not pick one.

## Reading and calling tools from the page

`getTools()` and `executeTool()` are for JavaScript on the page: an in-page assistant, a debug panel, tests. A browser's built-in agent reads tools through its own channel.

`getTools()` is a method of `document.modelContext`. Moving it to `window.getTools()` is under discussion in draft [PR #408](https://github.com/webmachinelearning/webmcp/pull/408) and is not in the spec text checked here. Keep calling `document.modelContext.getTools()`.

```js
const tools = await ctx.getTools()
const tool = tools.find((t) => t.name === 'search_products')
const json = await ctx.executeTool(tool, { query: 'mug' })
const result = JSON.parse(json) // executeTool resolves to a JSON string
```

- `executeTool()` only accepts a `Tool` object that came from `getTools()`. A hand-made object with the same fields is rejected *(polyfill-tested: `TypeError`)*.
- A `Tool` is a snapshot of one registration. Every `getTools()` call returns new objects *(polyfill-tested)*, and a `Tool` whose registration was aborted fails with `NotFoundError` even if the name was registered again.
- `Tool` attributes: `name`, `title`, `description`, `inputSchema`, `outputSchema`, `source` (the window that registered it; older builds called this `window`), `origin`, `annotations`.

## Events

`toolchange` fires on `document.modelContext` when the set of tools changes. `toolactivated` and `toolcancel` carry a `toolName` and fire when a call starts or is cancelled. Use them to show activity in the UI; do not rely on them for security decisions. Check support in the target browser before depending on them.

## Frames and origins

- The `tools` permissions policy defaults to `'self'`. A cross-origin iframe cannot register, list or call tools unless the embedder writes `<iframe allow="tools">`.
- `Permissions-Policy: tools=()` turns WebMCP off for a document and all its frames.
- A tool is visible only to same-origin documents by default. Cross-origin visibility needs both sides to opt in: the provider lists origins in `exposedTo`, and the caller lists origins in `getTools({ fromOrigins })`. Leave `exposedTo` empty unless the user asks for cross-origin tools.
- Whether a cross-origin iframe must also opt in before the browser's own agent uses its tools is under discussion in [issue #389](https://github.com/webmachinelearning/webmcp/issues/389). The spec text checked here does not require that opt-in. What it does require is the embedder's `allow="tools"`, and `exposedTo` / `fromOrigins` when another document calls the tools.

## TypeScript

Use the `webmcp-types` package, or declare the handful of types you use in a local `.d.ts`. Type `document.modelContext` as possibly undefined so the compiler forces the feature check.

The IDL types `execute`'s input as `object`, so `input.query` does not typecheck. Narrow it once with a helper and read fields as `unknown`:

```ts
export const fields = (input: unknown): Record<string, unknown> =>
  input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {}

async execute(input: object | undefined) {
  const { query, day } = fields(input)
  if (typeof query !== 'string') return { ok: false, message: 'query must be a string.' }
  // ...
}
```

The JavaScript samples in these references write `input?.query` for brevity.

## Pitfalls

- **Do not store `Tool` objects in application state, and do not serialize or copy them.** They are opaque handles. `JSON.stringify(tool)` gives `{}` *(polyfill-tested)*, and a copy made by spreading or `structuredClone` is not something `executeTool()` accepts. Keep tool names or your own ids in stores and call `getTools()` again when you need the handle.
- **Do not register in a place that runs twice** (a component that can mount twice, a module re-evaluated by hot reload) without aborting the previous registration first.
- **Do not assume the agent validated the input.** See above.
- **Do not build new code on `navigator.modelContext`.** If you find it in the codebase, migrate it and tell the user.
