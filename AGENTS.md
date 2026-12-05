# Repository instructions

## Mandatory frontend design contract

Before modifying any frontend source, read [PMO Portal UI Design Ecosystem](docs/design/ui-design-ecosystem.md). It is the normative specification for all UI components, tokens, interaction states, layouts, themes, responsive behaviour and verification.

- Reuse the canonical shared primitives; remove conflicting legacy declarations at their source.
- Do not introduce module-specific visual tokens or unexplained overrides. Any design-contract change must update the specification and shared implementation together, with review.
- Verify real rendered default, hover, focus, selected, expanded, active, invalid, disabled and loading states, not only resting screenshots.
- Record route, role, theme, accent, viewport, assertions, screenshot comparison and any unverified coverage in the pull request.
- Preserve authorization, approval governance, data and existing functionality. Do not merge a failing or unverified change; do not deploy to production without explicit approval.
- Existing deviations are remediation work, not exemptions. Do not claim full UI conformance without evidence for the entire audit inventory.
