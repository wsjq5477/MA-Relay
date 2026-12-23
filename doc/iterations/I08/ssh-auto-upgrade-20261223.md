# SSH automatic upgrade from legacy CodeAgent backend (alpha.77 candidate)

Date: 2026-12-23. Base: 79deca8c03508ec5c71777f8ea14e374f6f63762. Reported source daemon: 0.6.0-alpha.71-codeagent.3; packaged client: 0.6.0-alpha.76. The supplied disconnected snapshot is historical, not a live SSH diagnosis.

## Root cause and changes

- The previous olderDaemon predicate rejected the released CodeAgent suffix, so normal probe refused the unlisted version and even an explicitly approved reconnect could not enter automatic replacement. The installed Linux package was alpha.76 (not the release tag suffix).
- Parse recognized CodeAgent/recovery/workbench/native suffixes and compare numeric base alpha versions. Unknown tags, newer builds and ambiguous same-base customizations are not automatically replaced. Increase the Linux package version to alpha.77 to avoid a same-version digest collision.
- Restore a previously opted-in autoReconnect machine on desktop start, including a stale version refusal. Only a trusted, previously bound machine with matching UID/profile/install/state paths may enter the existing owned, authenticated, durably journaled maintenance controller. Explicit manual disconnect is honored; it requires the user to reconnect once. No password or key is invented.
- Stable startup operation ID per connection and source/target versions prevents repeat dispatch after restart; unknown receipts still query the original ID. A terminal failed attempt is not silently restarted. Explicit reconnect provides a fresh opportunity. Busy local/remote tasks or unresolved receipts retain existing blockers; no override or deletion of historical state.

## Evidence

97-PC Windows Node, isolated synthetic TCP SSH and installer/maintenance fixtures, 2026-12-23:
`node --test desktop/tests/ssh-recovery-integration.test.cjs desktop/tests/ssh-state-recovery.test.cjs desktop/tests/ssh-compatibility.test.cjs desktop/tests/ssh-unsupported-replacement.test.cjs desktop/tests/ssh-security.test.cjs`: 64 tests, 62 passed, 2 Linux-only skipped, 0 failed. Tests cover the reported suffix, both reconnect gates, no downgrade/unknown replacement, same-ID terminal replay, version refusal projection, host key and credential safety, and maintenance rejection/query. No real company Linux credentials or machine were accessed. Real remote daemon startup after replacement and independent host integration remain acceptance items on the company machine.
