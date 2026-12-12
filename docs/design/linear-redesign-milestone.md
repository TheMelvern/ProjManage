# Linear-first redesign — initial milestone

Historical implementation checkpoints below describe their original candidate status. The current scope and closure gate are tracked in [Final design acceptance and release closure](linear-redesign-release.md), with exact accepted source and Actions evidence in PR #58.
Status: implementation candidate; acceptance pending exact-commit CI and rendered visual review.

## Baseline and audit
- Main: 5b973adc5b707b2e185514d6055944bf6954960e. Draft PR #58 pilot head before redesign: 75cc0396649d11d996388527ad94a6ca555815e0.
- Source tree inventory: 51 frontend CSS files, 59 TSX files. Existing matrix exercises 58 routes, 18 appearance cases, Chromium/Firefox/WebKit.
- Last verified calendar run: [48114026495](https://github.com/TheMelvern/ProjManage/actions/runs/48114026495); historical, not current baseline acceptance.
- Previous icon head [48327804903](https://github.com/TheMelvern/ProjManage/actions/runs/48327804903): build/backend/audit passed; three browser jobs failed shared-controls, aggregate failed. Chromium log shows header utility icon foreground inherited accent rather than muted. Correct in shared icon owner and retain assertion.
- Shell properties overlap in app.css, adaptive-premium.css, product-design.css and workplace-layout.css. Keep structural compatibility rules until module audit; remove the conflicting selected inset border and utility colour rules in this increment. Full ownership consolidation is Phase 7.
- Existing reusable calendar and project approval behavior stay intact. The project pilot's bundle overhead is not resolved.

## Design references and icon decision
[Linear March 2026 refresh](https://linear.app/now/behind-the-latest-design-refresh): subdued navigation, consistent location/view controls, task-focused hierarchy. [2024 redesign](https://linear.app/now/how-we-redesigned-the-linear-ui): alignment, density and reduced visual noise.
Evaluate existing [Bootstrap](https://icons.getbootstrap.com/), [Phosphor](https://phosphoricons.com/), [Remix](https://remixicon.com/) and [Tabler](https://tabler.io/icons). Bootstrap is the bounded candidate because its 68 aliases and 46 pairs are already implemented and licensed; alternatives offer different weight/stroke systems but would require a new mapping and review. This is a source/maintenance decision, not a completed visual A/B evaluation. Keep Bootstrap, use filled navigation and shortcuts in both states, outline ordinary controls and filled status, preserve selected artwork for explicitly expanded/pressed actions. Evaluate actual light/dark shell before selecting another library.

## Candidate foundation/shell
22px semibold signed-in titles, 16px semibold section headings, neutral light/dark surfaces, six existing accents, 240/64px sidebar, 48px header, 36px navigation rows, 6px navigation radius, compact search label, no persistent selected border, stable icon silhouettes and unadorned horizontal home shortcuts. Preserve native search clearing, permission-gated navigation, mobile hit targets, all date and approval rules. Keep authentication heading and shared general field geometry until their dedicated workstreams.

## Acceptance
Run the existing complete CI including baseline/candidate artifacts; check desktop/light/dark, six accents, drawer/collapsed, 320px, search, utility icon colour, route selection, permissions, approval flows, accessibility and exact bundle comparison. Inspect representative actual screenshots, not just generated mockups. Do not merge before approval. Phases 4–11 (full primitives, data patterns, all modules, CSS ownership, responsive/accessibility/performance and release) are not completed by this increment. No production deployment.
