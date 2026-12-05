# Review service boundaries

A source-preserving extraction separates registration, request projection and transactional review decisions from the reviews HTTP controller. The original review decision implementation, including tenant checks, independent-checker checks, conditional state claim, transactional business mutations, audit events, notifications and post-commit verification email, remains intact. The service receives a guard-authenticated principal instead of an Express request. DTO validation and HTTP routes remain unchanged.

This is a narrow architecture improvement, not a rewrite of approval policy. Additional per-domain command handlers may be separated later if needed. The existing full integration, integrity, security, browser and visual checks remain mandatory.
