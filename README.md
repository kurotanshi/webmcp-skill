# webmcp-skill

An agent skill that helps a coding agent add [WebMCP](https://webmachinelearning.github.io/webmcp/) tools to an existing website, so browser AI agents can call the site's own functions instead of guessing at the UI.

[繁體中文說明](#繁體中文)

> **Status: v0.1.** WebMCP is a W3C Community Group draft in origin trial, and the API is still changing. The reference files were checked on 2026-12-10 against the spec's main branch (last commit 2026-12-08). Treat the spec as the authority.

## What the skill makes the agent do

1. **Survey** what a user can do on the site and where its state lives.
2. **Sort** those actions into three tiers: read-only, reversible write, needs the user's OK.
3. **Propose a tool list and wait** for a human to approve it. The site owner decides what an agent can see and do.
4. **Implement** with `document.modelContext`, so tools and UI share one state.
5. **Run a security pass**: untrusted content, tool poisoning, third-party scripts, server-side checks, data leaving the site.
6. **Verify** with polyfill unit tests and, when available, a real browser.

## Install

With the [`skills`](https://github.com/vercel-labs/skills) CLI:

```sh
npx skills add kurotanshi/webmcp-skill
```

By hand, for Claude Code:

```sh
git clone https://github.com/kurotanshi/webmcp-skill
cp -r webmcp-skill/skills/webmcp ~/.claude/skills/webmcp   # or <project>/.claude/skills/webmcp
```

Then ask your agent something like "add WebMCP tools to this site" or "review our WebMCP tools".

## What is inside

```
skills/webmcp/
├── SKILL.md                  the six-step workflow
├── references/
│   ├── api.md                API surface, lifecycle, feature detection, pitfalls
│   ├── tool-design.md        names, descriptions, schemas, results, examples per tier
│   ├── security.md           threats and the site-side checklist
│   ├── testing.md            Vitest with the polyfill, checks in a real browser
│   └── frameworks.md         Vue and Pinia, plain JavaScript
└── scripts/
    └── check-invisible.mjs   finds invisible characters in tool source files
```

## Limits

- The skill covers the site's side. Defenses inside the browser and the agent are out of a site's hands.
- Passing polyfill tests show the tool logic is right. They do not show that a particular agent can see or use the tools; check the [implementation status](https://github.com/webmachinelearning/webmcp/blob/main/implementation-status.md).
- The Vue and Pinia patterns come from a working demo. There are no React or Angular patterns here.
- Declarative form attributes are not in the spec text (see `declarative-api-explainer.md`). The skill has a short section on them; the same risk tiers and security checklist apply. The worked examples use `registerTool()`.
- The API facts were run against `@w3c/webmcp-polyfill` 0.2.2, not against a browser's native implementation.

## Other WebMCP skills

- [`build-webmcp-tools`](https://github.com/GoogleChromeLabs/webmcp-tools/tree/main/webmcp-skills) from Chrome Labs: design through conversation role-play, evals, React and Angular patterns, an audit checklist. Start there if you want Chrome's own recommendations.
- [`webmcpify`](https://github.com/github/awesome-copilot/tree/main/skills/webmcpify): a resumable pipeline for large apps that verifies every tool in a real Chrome.

This skill is smaller than both. Its focus is the three risk tiers and their gates, third-party scripts and tool poisoning on the site's side, and polyfill unit tests.

## Background

This skill grew out of the talk "Building agent-ready websites with WebMCP" at WebConf Taiwan 2026.

## License

MIT

---

## 繁體中文

這是一份給 coding agent 用的 skill，讓它幫現有網站加上 [WebMCP](https://webmachinelearning.github.io/webmcp/) 工具。瀏覽器裡的 AI Agent 可以直接呼叫網站提供的功能，不用再猜畫面。

> **目前是 v0.1。** WebMCP 還是 W3C Community Group 草案，仍在 Origin Trial，API 會再改。參考文件在 2026-12-10 對照規格的 main 分支（最後一次 commit 是 2026-12-08），有出入時以規格為準。

### Agent 會照這六步做

1. **盤點**：使用者在網站上能做哪些事，狀態放在哪裡。
2. **分三級**：唯讀、可復原寫入、要使用者點頭。
3. **列出工具清單，等人確認**：Agent 看得到什麼、做得到什麼，由網站的主人決定。
4. **實作**：用 `document.modelContext` 註冊，工具和畫面共用同一份狀態。
5. **資安檢查**：外部文字、Tool Poisoning、第三方腳本、後端把關、流出去的資料。
6. **驗證**：用 polyfill 跑單元測試，有瀏覽器就實際呼叫一次。

### 安裝

```sh
npx skills add kurotanshi/webmcp-skill
```

或是手動複製到 Claude Code：

```sh
git clone https://github.com/kurotanshi/webmcp-skill
cp -r webmcp-skill/skills/webmcp ~/.claude/skills/webmcp
```

裝好之後，跟 Agent 說「幫這個網站加上 WebMCP 工具」或「檢查我們的 WebMCP 工具」。

### 限制

- 這份 skill 只處理網站這一側。瀏覽器和 Agent 那一側的防禦，網站管不到。
- polyfill 測試通過，代表工具邏輯正確，不代表某個 Agent 一定看得到、用得了這些工具。各家支援狀況請看 [implementation status](https://github.com/webmachinelearning/webmcp/blob/main/implementation-status.md)。
- Vue 和 Pinia 的寫法來自實際運作的 demo；沒有 React 和 Angular 的寫法。
- 宣告式表單屬性不在規格正文裡（見 `declarative-api-explainer.md`）。這份 skill 有一段簡短說明，三級分類和資安檢查同樣適用；範例仍用 `registerTool()`。
- API 行為是用 `@w3c/webmcp-polyfill` 0.2.2 實測的，沒有在瀏覽器的原生實作上跑過。

### 其他 WebMCP skill

- Chrome Labs 的 [`build-webmcp-tools`](https://github.com/GoogleChromeLabs/webmcp-tools/tree/main/webmcp-skills)：先做對話設計再寫 schema 和評測，有 React、Angular 寫法和稽核清單。想照 Chrome 自己的建議做，從那份開始。
- [`webmcpify`](https://github.com/github/awesome-copilot/tree/main/skills/webmcpify)：給大型網站用的流程，可以中斷再接，每支工具都在真的 Chrome 裡驗證。

這份 skill 比那兩份小，重點在三級分類與把關做法、網站這一側對第三方腳本和 Tool Poisoning 的防禦，以及用 polyfill 跑單元測試。

### 由來

整理自 WebConf Taiwan 2026 的演講「透過 WebMCP 打造 Agent-Ready 的現代網站」。

### 授權

MIT
