# AfterSignal for Jira & Confluence — Privacy Policy

Last updated: 2026-12-10

AfterSignal is a proof-of-life succession app for Jira and Confluence,
built by Ivan Ghisleni (AfterSignal) for the Atlassian Codegeist 2026
hackathon.

## What data the app stores

- Atlassian account IDs of the policy owner, designated successor and
  guardians, as configured by the installing administrator/owner.
- Succession policy settings: inactivity window, grace period, escalation
  state and timestamps of the last proof-of-life activity observed inside
  Jira/Confluence (issue/page events).
- A hash-chained audit trail of succession events (reminders, warnings,
  vetoes, transfers), stored in Forge app storage (KVS) within Atlassian's
  infrastructure.

The app does not store passwords, does not read issue/page content beyond
the metadata needed to reassign ownership, does not sell data, and does not
send data to third-party servers. All processing happens inside Atlassian
Forge.

## Retention and deletion

Data is kept while the app is installed. Uninstalling the app removes its
Forge storage. To request deletion or ask questions, contact:
kriptorossa@gmail.com

## Support

Customer support contact: kriptorossa@gmail.com

## Terms of service

The app is provided "as is" for evaluation during Codegeist 2026, without
warranty of any kind. By installing it you agree to use it only on sites
you administer.
