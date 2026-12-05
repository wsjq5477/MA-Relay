# Windows Codex worker heartbeat sharing conflict

Date: 2026-12-05. Scope: Windows Codex worker liveness and native terminal receipt, with a real independent Linux DeepSeek Harness target. Not a release or a Windows installer test.

## Reproduction and boundary

A Windows native Codex session used the scoped MA-Relay MCP tools to delegate to DSH on an independent Linux host. The first task completed after the SSH observation link was intentionally reopened against the original daemon. On the next turn the original DSH session returned the expected answer and the Windows Codex worker recorded the text output. The worker then exited on Windows EPERM while atomically replacing heartbeat.json. No terminal worker event was recorded. Reading the original task again correctly left it unknown. It was not resubmitted and a partial output was not promoted to a confirmed result.

## Fix

Only an atomic replacement of an existing Windows worker heartbeat may skip a tick when rename reports EPERM, EACCES or EBUSY. The previous timestamp is preserved. The next tick attempts a normal atomic write. Other writes, other platforms, a missing original heartbeat and unrelated errors still fail closed. Cleanup applies only to the temporary file created for that replacement; the existing timeout, request identity and terminal event checks are unchanged.

## Controlled verification

The Windows Codex host and heartbeat test suites passed 7/7, including an injected rename failure, preservation of the last timestamp, recovery on the next write, and fail-closed cases. The separate current-tree caller, native CLI, and MCP routing suites passed 52 cases with one Linux-only case skipped on Windows.

Before merging, the Windows Codex host and heartbeat suites passed 8/8 on the b733bf2 integration base with this patch applied (the upstream host suite has one additional case). This merge check did not rerun the independent-machine live case below.

## Independent-machine retest

The patched Windows worker ran two new, distinct synthetic turns through native Codex, the production scoped Coordinator/MCP path, SSH, and an independent Linux DSH 0.2.2-rc.5 node. An EPERM sharing error was injected once per Windows worker. Both turns returned the exact expected child output and had confirmed terminal receipts on both hosts. The first task was accepted before the observer dropped; the original daemon was reused. The second turn reused both the original Codex and DSH native sessions. Exactly two intended remote submissions were observed. The earlier uncertain task remains unchanged. The reverse DSH-to-Linux-Codex TODO-022 and release packaging are not covered by this case.
