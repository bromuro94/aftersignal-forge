# Codegeist 2026 — Devpost submission draft

**Deadline:** 22 December 2026, 12:00 pm Pacific (20:00 UTC)
**Category:** Apps for Software Teams
**Bonus tracks to consider:** Best Marketplace Published App (only if published/review ticket by deadline — optional, do not claim otherwise)

## Project name
AfterSignal for Jira & Confluence

## Tagline (≤ ~60 chars)
Succession for teams: your work reaches who you chose.

## Inspiration
Every team has a bus-factor problem. One person owns the critical tickets,
runbooks and pages — then they go on leave, switch teams, get sick, or leave
the company, and ownership silently rots until something breaks. We built
AfterSignal originally as a crypto inheritance dead man's switch; Codegeist
asked "build with context, ship with confidence" — and the missing context in
every Jira/Confluence site is: *who owns this when its owner disappears?*

## What it does
AfterSignal is a proof-of-life succession layer for Jira and Confluence.
An owner designates a successor, guardians, an inactivity window and a grace
period. Normal work is proof-of-life: issue updates, assignments, comments
and page edits reset the clock passively via Forge product-event triggers;
there's also an explicit "I'm here" check-in. As silence grows, an escalation
ladder runs — remind owner (50%), warn successor/guardians (75%), grace
period with guardian veto (100%) — and finally an hourly Forge scheduled
trigger automatically reassigns the owner's open issues and transfers
Confluence page ownership to the successor, with explanatory comments.
Every step lands in a hash-chained, tamper-evident audit trail.

## How we built it
Pure Forge, no external server: UI Kit (`@forge/react`) surfaces
(jira:issuePanel, jira/confluence globalPage, Confluence macro),
`@forge/resolver` backend, hourly `scheduledTrigger` sweep, product-event
`trigger` heartbeats, `@forge/kvs` storage, `@forge/api` asApp() calls to
Jira REST (JQL search, assign, comment) and Confluence REST (CQL owner
search, v2 page-owner update with content-property fallback). The core
succession logic is a dependency-free module with 9 passing unit tests
(ladder stages, idempotency, veto permissions, audit-chain tamper detection,
full transfer sweep with fake clients).

## Challenges we ran into
- Acting for an absent user: everything runs asApp() with minimal scopes,
  and self-generated events are filtered so our own comments never count as
  the owner's proof-of-life.
- Confluence page ownership: v2 update-page owner change can be rejected by
  some tenants, so we built an honest fallback (queryable content property +
  audit record) instead of silent failure.
- Demoing a 14-day process in 5 minutes: a clearly-labelled demo clock
  advances simulated time and sweeps immediately; advances are audit-logged.

## Accomplishments we're proud of
A complete, automatic succession loop — policy, passive heartbeats,
escalation, veto, transfer, audit — running entirely on Forge, with the
logic core fully unit-tested offline and a hash-chained audit trail judges
can verify in the UI.

## What we learned
Forge's trigger + scheduledTrigger + KVS combination is a genuine
"automation with memory" platform: events for proof-of-life, schedule for
the switch, KVS for state and audit. Designing for absence (the user is
gone) inverts normal app assumptions about auth and notifications.

## What's next
Marketplace publication, Rovo agent ("who succeeds whom on this team?"),
Teamwork Graph context (suggest successors from collaboration patterns),
per-project policies, and Slack/email digests via Forge remote.

## Built with
Atlassian Forge, UI Kit (@forge/react), @forge/api, @forge/kvs,
@forge/resolver, Jira REST API v3, Confluence REST API v2, Node.js 24

## Try it / installation link
<INSTALLATION_LINK_FROM_FORGE_DEPLOY — fill after `forge deploy` + sharing>
Testing instructions for judges:
1. Install on a Jira+Confluence Cloud site (link above).
2. Create 2–3 issues assigned to yourself; open the AfterSignal issue panel.
3. Create a policy: successor = a teammate/test user, 14 days, 2 grace.
4. Click "Demo: +7 days & sweep" twice — watch REMINDED → WARNED.
5. Once more (+7) — GRACE, then transfer: issues reassigned to successor
   with explanatory comments; audit trail shows every step, chain valid.
6. Reset demo: create a fresh policy and press "I'm here" to see the clock reset.

## Video
<YOUTUBE_URL — public, under 5 minutes; script in DEMO_SCRIPT.md>

## Forge requirement statement
The project is a Forge app (manifest.yml with jira:issuePanel,
jira:globalPage, confluence:globalPage, macro, scheduledTrigger, trigger and
function modules) integrating Jira and Confluence. It was built during the
Codegeist submission period (from 27 Oct 2026) as a new Forge app adapting
the AfterSignal succession concept.
