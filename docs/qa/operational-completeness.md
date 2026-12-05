# Operational queue completeness

The approval center opts into server-authorized scope/status filters, exact counts and cursor paging. The legacy API shape and pending-project lookups remain compatible; the interactive queue can reach older records instead of silently filtering only the newest 150. Cursors use createdAt and id to handle identical timestamps, and every page rechecks permissions and tenant boundaries. A disposable API regression creates 160 approved records and an older pending record, validates complete iteration, independent checker visibility, counts and malformed-filter rejection.

## Resumable private project drafts

Workspace drafts are explicitly saved and loaded, scoped to the authenticated organization and individual user. No draft changes bypass project maker/checker approval. Version-based compare-and-swap rejects concurrent stale writes and keeps a versioned tombstone on clear. Submission atomically clears only the matching saved version. Existing tab-local autosave remains available. Draft payload structure and size are validated; incomplete forms are permitted. No automatic synchronization or merge of conflicting drafts is attempted.

The earlier unmerged PR #12 module-scoped approval smoke-test objective is incorporated into the current browser lifecycle, including newer sprint and claim mappings and the paged independent-checker queue. No approval is performed through an unscoped list lookup in that helper.

The workspace draft controls use the existing shared action component in a compact header disclosure. An expanded private-draft panel provides explicit save, load, clear and operation-status states, with full-width actions on narrow screens. Actual browser captures include the open and resumed draft state.
