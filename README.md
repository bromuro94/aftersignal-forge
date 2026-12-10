# AfterSignal for Jira & Confluence

**What happens to your tickets and docs when you disappear? They reach the person you chose.**

AfterSignal is a proof-of-life succession layer for teams, built on Atlassian
Forge for **Codegeist 2026** (category: Apps for Software Teams). Every team
has a bus-factor problem: one person owns the critical issues, runbooks and
pages — then they go on leave, change roles, get sick, or leave the company,
and ownership silently rots. AfterSignal makes succession explicit, automatic
and auditable.

## How it works

1. **Policy** — an owner designates a successor (and optional guardians),
   an inactivity window (e.g. 14 days), a grace period, and scope
   (Jira / Confluence / both, optionally per project/space).
2. **Proof-of-life** — the clock resets passively whenever the owner updates,
   is assigned, or comments on an issue, or edits a page (Forge product-event
   triggers), or actively via the **"I'm here"** check-in button.
3. **Escalation ladder** — at 50% silence the owner is reminded, at 75% the
   successor and guardians are warned, at 100% a grace period opens where a
   guardian can **veto** ("I spoke to them, they're fine").
4. **Automatic transfer** — after window + grace with no proof-of-life, an
   hourly Forge `scheduledTrigger` sweep reassigns the owner's open Jira
   issues to the successor (with an explanatory comment on each) and
   transfers Confluence page ownership via the v2 API (with an honest
   content-property fallback if a tenant rejects owner change).
5. **Audit trail** — every reminder, warning, veto, heartbeat reset and
   transfer is appended to a **hash-chained audit log** in Forge KVS;
   the UI shows chain validity. Tampering is detectable.

No external server, no cron of ours, no keeper: Forge functions on
Atlassian's cloud run the switch. The app acts `asApp()` precisely because
the owner is absent — that is the point.

## Judge/demo mode

A 14-day ladder can't be watched live, so each policy has a clearly labelled
**demo clock**: "Demo: +7 days & sweep" advances simulated time and runs the
sweep immediately, so judges see remind → warn → grace → transfer (real
reassignments on the test site) in under two minutes. Demo advances are
recorded in the audit chain as `demo-clock-advanced`.

## Forge modules used

| Module | Purpose |
|---|---|
| `jira:issuePanel` | Policy status + check-in on every issue |
| `jira:globalPage` / `confluence:globalPage` | Team succession dashboard |
| `macro` | Succession status embedded in Confluence pages |
| `scheduledTrigger` (hourly) | The dead man's switch sweep |
| `trigger` (Jira/Confluence events) | Passive proof-of-life heartbeats |
| `function` + `@forge/resolver` | Backend resolvers |
| UI Kit (`@forge/react`, `render: native`) | All surfaces, UserPicker included |
| `@forge/kvs` (`storage:app`) | Policies + hash-chained audit |
| `@forge/api` `asApp()` | Jira search/assign/comment, Confluence CQL + page owner update |

Scopes are minimal for the job: `storage:app`, `read/write:jira-work`,
`read:jira-user`, Confluence content/page/props read+write, `read:confluence-user`.
Run `forge lint --fix` after registration to let the CLI confirm scopes.

## Develop / deploy

Prerequisites: Node 22+/24, Forge CLI (`npm i -g @forge/cli`), an Atlassian
developer account and a Jira+Confluence Cloud dev site.

```bash
npm install
npm test            # 9 unit tests: ladder, veto, audit chain, full sweep
npm run check       # syntax + offline manifest validation
forge login         # Ivan's Atlassian account
forge register      # assigns app.id into manifest.yml
forge lint --fix    # confirm scopes/modules against the platform
forge deploy
forge install --site <your-site>.atlassian.net --product jira
forge install --site <your-site>.atlassian.net --product confluence
```

Then create a policy from the issue panel or the AfterSignal global page,
assign yourself a few issues, and use the demo clock to watch succession run.

## Architecture

- `src/lib/succession.js` — pure policy/ladder/veto/audit logic (no deps)
- `src/lib/engine.js` — sweep engine with injected clients/store (testable)
- `src/lib/clients.js` — Jira/Confluence REST via `@forge/api`
- `src/lib/store.js` — Forge KVS persistence; `memory-store.js` for tests
- `src/resolvers/index.js` — UI resolvers (getState, savePolicy, checkIn, veto, demoAdvance…)
- `src/index.js` — function entry points (resolver, sweep, product events)
- `src/frontend/index.jsx` — UI Kit surfaces
- `test/succession.test.js` — 9 tests, all passing offline

## Honest limitations

- Notifications are Jira comments (Forge apps can't email arbitrary users);
  Jira's own notification system emails watchers/assignees/mentions.
- Confluence page-owner change uses the v2 update-page API; if a tenant
  rejects it, succession is recorded as a queryable content property instead
  and the audit log says so (`ownerChanged: false`). Never silent failure.
- Self-generated events are filtered so our own comments/reassignments never
  count as the owner's proof-of-life.
- Built for Codegeist 2026; not yet Marketplace-published.

## License

MIT — Ivan Ghisleni, 2026. Part of the AfterSignal family (the same
proof-of-life succession idea, originally built for crypto inheritance).
