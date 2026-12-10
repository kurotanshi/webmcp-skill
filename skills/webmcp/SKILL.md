---
name: webmcp
description: Add WebMCP tools to a website so browser AI agents can call the site's own functions instead of guessing at the UI. Use this skill whenever the user mentions WebMCP, document.modelContext, navigator.modelContext, registerTool, "agent-ready" or "AI-ready" websites, exposing site features to ChatGPT / Gemini / Claude / Chrome's built-in agent, or asks to review, test or secure existing WebMCP tools, even if they only say "let AI agents use my site". Covers surveying the site, sorting actions into three risk tiers, getting the tool list approved by a human, implementation that shares state with the UI, a site-side security pass, and verification.
---

# WebMCP

WebMCP lets a page register tools (a name, a description, a JSON Schema and an `execute` function) on `document.modelContext`. A browser agent that supports WebMCP calls those tools directly, in the user's tab and with the user's session, instead of reading pixels and clicking.

Your job with this skill is to add tools to an existing site (or review tools that are already there) in a way the site owner stays in control of: they decide what an agent can see and what it can do.

## Before you write code

WebMCP is a W3C Community Group draft in origin trial, and the API has changed several times. `references/api.md` was checked on 2026-12-10 against the spec's main branch (last commit 2026-12-08).

- If you can reach the web, skim the IDL in the current spec (<https://webmachinelearning.github.io/webmcp/>) first. Where it differs from `references/api.md`, follow the spec and tell the user what changed.
- Write new code against `document.modelContext`. Older tutorials use `navigator.modelContext`. Chrome deprecated that name in version 150 and removed it in version 152.
- This skill's worked examples register tools from JavaScript with `registerTool()`. HTML forms can be tools too; see [Declarative forms](#declarative-forms). That form is not in the spec text.
- Tools are a progressive enhancement. The site has to work exactly as before in a browser with no WebMCP, so guard every entry point with feature detection.

## Workflow

Work through these six steps in order. Step 3 is a hard stop: do not write tool code until the user has approved the list.

### 1. Survey the site

Read the code before proposing anything. You are looking for:

- **What a user can do here**: search, filter, open, save, submit, buy. List actions, not pages.
- **Where state lives**: a store (Pinia, Redux, Zustand, signals), component state, the URL, the server. Tools will call into this, so find the functions the UI already calls.
- **What is user-generated or third-party**: reviews, comments, names, anything fetched from another origin. This text can carry prompt injection.
- **What is already protected and how**: login, roles, rate limits, confirmation dialogs. A tool must not become a way around them.
- **Third-party scripts on the page**: analytics, chat widgets, ads. Any script on the page can also call `registerTool`.
- **Anything that already knows tool names**: an in-page assistant's prompt, a server-side allowlist, a debug panel, docs, tests. Search for existing names before adding or renaming a tool; a rename that misses one of these breaks it.
- **Framework and test setup**, so the implementation and tests match the project.

### 2. Sort actions into three tiers

| Tier | What it covers | Examples | How it is exposed |
| --- | --- | --- | --- |
| 1. Read-only | Looks things up, changes nothing | search, get details, list saved items | Always registered. `readOnlyHint: true`, the other hints `false` |
| 2. Reversible write | Changes state the user can undo in one step, with no cost to anyone else. Includes tools that only change what is on screen | favorite, add to cart, fill a draft, apply a filter, open a dialog | Always registered. Every hint `false`, including `readOnlyHint`. Returns the full state after the change |
| 3. Needs the user's OK | Hard to undo, costs money, sends something to other people, or touches account security | submit, post, pay, delete, change password | `consequentialHint: true`, the other hints `false`, **and** a real gate (below) |

Set every hint to `true` or `false`: `readOnlyHint`, `untrustedContentHint`, `consequentialHint` and `debugging`. `untrustedContentHint` follows the result, not the tier. Set it to `true` when the tool can return other people's text. The IDL still fills an omitted hint in as `false`, but [issue #53](https://github.com/webmachinelearning/webmcp/issues/53) leans toward a tri-state (unset, true, false) and [PR #407](https://github.com/webmachinelearning/webmcp/pull/407) proposes dropping those defaults, so an agent may treat an unset hint as unknown. An explicit `false` is a claim either way. Details are in `references/api.md`.

If you are unsure between two tiers, pick the higher one. Some actions should not be tools at all (password reset, changing payment details, admin functions); say so in the list instead of quietly leaving them out.

A tier 3 tool needs a gate that code enforces, because `consequentialHint` is only a signal that an agent may ignore. Use one of these:

- **The tool does not exist until the user acts.** Register it only after the user has done something explicit in the page (confirmed a form, ticked a box), and unregister it afterwards. An agent cannot call a tool that is not there. The tool sends a snapshot taken at confirmation, and any later edit withdraws the confirmation.
- **The tool asks in the page.** `execute` opens a confirmation in the site's own UI showing exactly what will be sent, and waits for the user's click. Cancel returns `{ ok: false, message: "The user cancelled." }`.

Either way the server still authorizes and validates the request, the same as it does for the button.

### 3. Propose the tool list and wait

Show the user a table and ask for approval. Keep it small: five to ten tools that cover the site's main jobs beat one tool per button.

```
| Tool | Tier | Wraps | Input | Returns | Gate / notes |
| search_products | 1 | catalog store `search()` | query, category? | count, items[id, title, price] | none |
| set_favorite | 2 | favorites store `set()` | id, favorited | ok, favorites[] | none |
| submit_order | 3 | POST /api/orders | (none: uses the cart) | ok, orderId | registered only after the user confirms the cart |

Left out on purpose: change_password (account security), delete_account.
Untrusted content: get_reviews returns customer-written text.
```

Then stop and wait. The user may remove tools, move one up a tier or rename things. This is the step where the site owner decides what an agent can see and do, so do not skip it even when the list seems obvious.

### 4. Implement

Read `references/api.md` for the exact API and `references/tool-design.md` for names, descriptions, schemas and results. For framework specifics, read `references/frameworks.md`.

The rules that matter most:

- **One state, two callers.** `execute` calls the same store action or function the button calls. Do not script the DOM (`querySelector(...).click()`) and do not keep a second copy of state for the agent. When the agent favorites something, the star on screen changes because both paths write to the same place. If the logic you need sits inline in a component (a `fetch` inside a click handler), move it into a shared function first, have the component call it too, and tell the user you moved it.
- **Wait for the screen.** Await the state change and the framework's next render before returning, so the result and the page agree when the agent looks.
- **Validate inside `execute`.** `inputSchema` tells the agent what to send; nothing guarantees the input matches it. Check every field and treat the input like any other untrusted request. A missing or wrong-typed required field returns `ok: false` with a reason; do not coerce it into a value that changes something (a missing `favorited` must not become `false`).
- **Return reasons, not exceptions.** For expected failures return `{ ok: false, message: "No product with id p-99. Call search_products to find the id." }`. The agent reads the message to choose its next step. Throw only for real bugs and for aborts.
- **Return the state after a write.** A write tool returns the resulting state (the full favorites list, the cart contents), so the agent does not need a second call to check, and a repeated call is visible as a repeat.
- **Tie registration to a lifetime.** Pass an `AbortSignal` to `registerTool` and abort it when the owning component or page goes away. A second registration with the same name rejects.
- **Register together, then signal ready.** Register the base tools with `Promise.allSettled`, check each result and log any failure with the tool's name, and wrap the registration in `waitForToolsUntil?.()` so an agent does not read half a list.
- **Nothing sensitive in results.** No tokens, internal ids, emails or other users' personal data. Whatever a tool returns goes to the agent's model provider.

### 5. Security pass

Read `references/security.md` and check every row of its checklist against what you built. Report each row as done, not applicable (with the reason), or needs the site owner (for example a response header you cannot set from the front end). Do not mark a row done on the strength of a hint annotation alone.

### 6. Verify

Read `references/testing.md`. At minimum:

1. Unit tests with the polyfill: each tool is registered, a valid call returns the expected shape, and a bad input returns a reason instead of throwing.
2. A tier 3 tool cannot be called before its gate is satisfied (it is absent from `getTools()`, or it returns `ok: false` when the user cancels), disappears when the user edits after confirming, and sends once when called twice together.
3. The UI reflects a tool call, checked in a real browser if you have one.
4. The site still works with WebMCP unavailable.

Run the tests and the project's type check and build. Report what you ran and what passed; if you could not run something, say so.

## Final report

End with a short report in this shape:

```
## WebMCP tools added
| Tool | Tier | File | Gate |

## Security checklist
| Item | Status | Note |

## Verified
- what was run, and the result

## Needs the site owner
- headers, origin trial token, server-side checks you could not make
```

## Reviewing existing tools

When the site already has WebMCP tools, skip to steps 5 and 6, and also check each tool against `references/tool-design.md`. Report findings by severity; do not rewrite working tools without asking.

## Declarative forms

The form-attribute API lives only in the spec repository's [`declarative-api-explainer.md`](https://github.com/webmachinelearning/webmcp/blob/818b5c0492a8a23a4ee8bc3d988416684a380f3f/declarative-api-explainer.md). It is not in the spec text (`index.bs`) this skill was checked against. Chrome documents the shape it ships at <https://developer.chrome.com/docs/ai/webmcp/declarative-api>. For longer patterns, use Chrome Labs' [`build-webmcp-tools`](https://github.com/GoogleChromeLabs/webmcp-tools/blob/main/webmcp-skills/skills/build-webmcp-tools/references/declarative-patterns.md) reference.

A form with `toolname` and `tooldescription` is a tool. Its fields are the input.

```html
<form toolname="search_flights" tooldescription="Search flights and show the matches on this page.">
  <input type="text" name="query" toolparamdescription="Keywords, for example Paris.">
  <button type="submit">Search</button>
</form>
```

Without `toolautosubmit`, the agent fills the form and the user submits it. With `toolautosubmit`, the agent submits it. The risk tiers and the security checklist still apply: a form that posts, pays or deletes is tier 3, and a form that returns other people's text is untrusted content. The worked examples in this skill stay on `registerTool()`.

## Reference files

- `references/api.md`: the API surface, lifecycle, feature detection, polyfill, typing, and pitfalls. Read before writing any registration code.
- `references/tool-design.md`: naming, descriptions, schemas, result shapes, examples per tier, and long-running tasks.
- `references/security.md`: threats and the site-side checklist.
- `references/testing.md`: Vitest with the polyfill, checks in a real browser, DevTools.
- `references/frameworks.md`: Vue and Pinia and plain JavaScript patterns, and where to look for React and Angular. The code samples in the references use placeholder store and function names; use the project's own.
- `scripts/check-invisible.mjs`: finds invisible characters in tool source files. Used by the security pass.
