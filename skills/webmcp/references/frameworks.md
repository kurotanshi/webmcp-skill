# Framework patterns

The same three rules apply everywhere:

1. **Tools are created by plain functions** (`createSearchTool()` returns the tool object) with no framework imports beyond the store. This keeps them unit-testable. One file per tool is a sensible default; group small related tools if the project prefers.
2. **Registration happens in one place**, tied to the lifetime of the thing that owns the state, with an `AbortController` aborted on teardown.
3. **`execute` reads and writes the same state the UI renders from.**

Store and function names in the samples (`useFavoritesStore`, `setFavorite`, `list`) are placeholders. Use the names the project already has, and check a new name against existing ones: in Pinia, an action that shares a name with a getter typechecks and then fails at runtime.

Every sample registers through this helper, so a failed registration is reported with the tool's name instead of disappearing inside `Promise.allSettled`:

```js
export async function registerAll(ctx, tools, signal) {
  const results = await Promise.allSettled(tools.map((tool) => ctx.registerTool(tool, { signal })))
  results.forEach((result, i) => {
    if (result.status === 'rejected' && !signal.aborted) {
      console.error(`WebMCP: could not register ${tools[i].name}`, result.reason) // or your error tracker
    }
  })
}
```

## Contents

- [Vue 3 and Pinia](#vue-3-and-pinia)
- [React and Angular](#react-and-angular)
- [Plain JavaScript](#plain-javascript)
- [Server-rendered and multi-page sites](#server-rendered-and-multi-page-sites)

## Vue 3 and Pinia

Create the context before mounting, register in a composable called once from the root component.

```ts
// main.ts
const ctx = await ensureModelContext()        // see api.md
const app = createApp(App)
app.use(createPinia())
app.provide('modelContext', ctx)
app.mount('#app')
```

```ts
// composables/useSiteTools.ts
import { onUnmounted } from 'vue'

export function useSiteTools(ctx: ModelContext | null) {
  if (!ctx) return
  const registration = new AbortController()
  const { signal } = registration

  const ready = registerAll(ctx, [createSearchTool(), createSetFavoriteTool()], signal)
  ctx.waitForToolsUntil?.(ready)

  onUnmounted(() => registration.abort())
}
```

```ts
// tools/setFavorite.ts
import { useFavoritesStore } from '@/stores/favorites'

export function createSetFavoriteTool() {
  return {
    name: 'set_favorite',
    // ...
    async execute(input) {
      if (typeof input?.id !== 'string') return { ok: false, message: 'id must be a string.' }
      if (!getSession(input.id)) {
        return { ok: false, message: 'No session with that id. Call search_sessions to find the id.' }
      }
      if (typeof input?.favorited !== 'boolean') return { ok: false, message: 'favorited must be true or false.' }
      const store = useFavoritesStore()   // resolved at call time, after Pinia is installed
      store.setFavorite(input.id, input.favorited)
      await nextTick()                    // the star has re-rendered before the agent hears back
      return { ok: true, id: input.id, favorited: store.has(input.id), favorites: store.list() }
    },
  }
}
```

- Call `useXxxStore()` inside `execute`, not at module top level, so it runs after `app.use(pinia)` and uses the active Pinia in tests (`setActivePinia(createPinia())`).
- The component that renders the star reads the same store, so it updates when the agent calls the tool. No events or manual DOM updates are needed.
- A tool that depends on state (the tier 3 "exists only after confirmation" gate, an `enum` built from current data) is registered and aborted from a `watch` on that state. See `tool-design.md`.
- When registration can be triggered from more than one place (a `watch` plus a route change), keep the promise of the registration in flight and have later triggers wait for it. Two overlapping runs can otherwise report "ready" before the tools exist.
- If the logic a tool needs lives inline in a component (a `fetch` in a click handler), move it into a composable or store action, call it from both the component and the tool, and tell the user you moved it.
- Do not put a `Tool` from `getTools()` into a `ref`, `reactive` or a Pinia store. Store tool names and fetch the handle when needed. See the pitfalls in `api.md`.

## React and Angular

This skill has no tested patterns for React or Angular. Chrome's own skill, `build-webmcp-tools` in <https://github.com/GoogleChromeLabs/webmcp-tools> (`webmcp-skills/`), has reference files for both; use those for the registration code, and keep this skill's tiers, gates and security checklist.

The three rules above still apply: `execute` must read state at call time (pass the store object, not a value captured in a render), and registration must be undone when the owning component unmounts.

## Plain JavaScript

```js
const ctx = await ensureModelContext()
if (ctx) {
  const registration = new AbortController()   // abort it to take the tools away, for example on logout
  const ready = registerAll(ctx, [createSearchTool()], registration.signal)
  ctx.waitForToolsUntil?.(ready)
}
```

Do not abort on `pagehide`. The tools go away with the document, and a page restored from the back/forward cache does not run its scripts again, so it would come back without its tools.

If the page has no central state, make one small module that owns it (`cart.js` exporting `getCart`, `setCart`, `subscribe`) and have both the DOM code and the tools use it. Do not have tools click buttons.

## Server-rendered and multi-page sites

- Registration code runs in the browser only. Guard with `typeof document !== 'undefined'` or the framework's client-only hook (`onMounted`, `useEffect`, a `.client` file).
- Tools belong to a document. After a full page navigation they are gone and the new page registers its own; register the tools that make sense for each page instead of the whole site's list everywhere.
- In a single-page app, keep site-wide tools registered at the root and page-specific tools registered by the route component, each with its own `AbortController`. Routes that should expose no tools (admin, account security) need the root registration aborted while they are active; a `Permissions-Policy` header cannot do this, because client-side navigation does not load a new document.
