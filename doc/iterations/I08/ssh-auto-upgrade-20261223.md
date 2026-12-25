# SSH automatic upgrade from legacy CodeAgent backend (alpha.77 candidate)

Date: 2026-12-23. Base: 79deca8c03508ec5c71777f8ea14e374f6f63762. Reported source daemon: 0.6.0-alpha.71-codeagent.3; packaged client: 0.6.0-alpha.76. The supplied disconnected snapshot is historical, not a live SSH diagnosis.

## Root cause and changes

- The previous olderDaemon predicate rejected the released CodeAgent suffix, so normal probe refused the unlisted version and even an explicitly approved reconnect could not enter automatic replacement. The installed Linux package was alpha.76 (not the release tag suffix).
- Parse recognized CodeAgent/recovery/workbench/native suffixes and compare numeric base alpha versions. Unknown tags, newer builds and ambiguous same-base customizations are not automatically replaced. Increase the Linux package version to alpha.77 to avoid a same-version digest collision.
- Restore a previously opted-in autoReconnect machine on desktop start, including a stale version refusal. Only a trusted, previously bound machine with matching UID/profile/install/state paths may enter the existing owned, authenticated, durably journaled maintenance controller. Explicit manual disconnect is honored; it requires the user to reconnect once. No password or key is invented.
- Stable startup operation ID per connection and source/target versions prevents repeat dispatch after restart; unknown receipts still query the original ID. A terminal failed attempt is not silently restarted. Explicit reconnect provides a fresh opportunity. Busy local/remote tasks or unresolved receipts retain existing blockers; no override or deletion of historical state.

## Evidence

Windows test machine Windows Node, isolated synthetic TCP SSH and installer/maintenance fixtures, 2026-12-23:
`node --test desktop/tests/ssh-recovery-integration.test.cjs desktop/tests/ssh-state-recovery.test.cjs desktop/tests/ssh-compatibility.test.cjs desktop/tests/ssh-unsupported-replacement.test.cjs desktop/tests/ssh-security.test.cjs`: 64 tests, 62 passed, 2 Linux-only skipped, 0 failed. Tests cover the reported suffix, both reconnect gates, no downgrade/unknown replacement, same-ID terminal replay, version refusal projection, host key and credential safety, and maintenance rejection/query. No real company Linux credentials or machine were accessed. Real remote daemon startup after replacement and independent host integration remain acceptance items on the company machine.

## 2026-12-25 Dot Linux independent verification

Scope: actual local loopback TCP SSH/SFTP fixture, actual `SshInstaller` and released-source daemon builds, isolated non-root UID 1000. No company SSH address, production account, credentials, model or real task was used. This is **partial actual installation/staging evidence, not an end-to-end automatic upgrade pass**.

### Authenticity and package identity

- Public exact `v0.6.0-alpha.71-codeagent.3` release was not found (404). The [plain alpha.71 release](https://github.com/wsjq5477/MA-Relay/releases/tag/v0.6.0-alpha.71) and [alpha.77 release](https://github.com/wsjq5477/MA-Relay/releases/tag/v0.6.0-alpha.77) expose Windows EXE/checksum assets, not the Linux bundle required for this reproduction. The suffix compatibility evidence remains a controlled regression, not a claim about the exact original installed binary.
- Downloaded the actual plain alpha.71 release source commit `1b2e3717151873fdb006d2b476e6b14e1fda8bbb`; source archive SHA256 `08b475833a15356c34b33138163b9ab31fbd9d7d31ed4c2502e2ed996ccb3102`. Independently staged that source and the current candidate `94b690b` via each source's production `stageLinuxPackage` using Node v24.24.0, native owned-stop helper and Linux x64 runtime. Old: 1,726 files, 154,913,555 bytes; manifest digest `0233516c33ad2d6bfe28b795ac0b33bfc61eb6269c1a161dd1571b568755b54b`. Candidate .77: 1,753 files, 155,516,478 bytes; manifest digest `de86ac955023da0e7f89f9682862d5363fd172c609c96aba669a68b079706efa`.
- Rebuilt source is **not** the published frozen Linux bundle: the .71 published pin is `7802a4a233b0b879f48985868f2c92b73e4cef2171afaa82aa0593a1254cac31`, different from the fresh source-build digest. Production probe returned `SSH_VERSION_CONFLICT`, retained the original installation and did not overwrite the pin. Do not relax this protection to force the test through.

### Actual Linux installer results

Reproduction script: `desktop/tests/linux-ssh-auto-upgrade-real.cjs`. Requires a non-root Linux environment permitting local Unix sockets, a built current source tree with production dependencies, and actual old/current staged packages. In the cloud lab (from the repository root):

```sh
LAB="$PWD/.workbench-test/ssh-upgrade-lab"
node desktop/tests/linux-ssh-auto-upgrade-real.cjs "$LAB/current" "$LAB/old71/desktop/.linux-package" "$LAB/current/desktop/.linux-package"
```

The source trees were independently installed using `npm ci --omit=dev --ignore-scripts`, built with fixed TypeScript 6.0.3, @types/node 22.20.5 and @types/ws 8.18.2, and staged using their respective production package builders. The three arguments refer to those actual prepared inputs; no source labels were rewritten. The script uses a short isolated `/tmp` root, synthetic SSH host/client keys and a synthetic Pi worker if the daemon can boot. It removes its own temporary root on exit. Exit 2 is explicitly **blocked**, not pass.

Actual evidence (lab log `ssh-auto-upgrade-real-short.log`):

1. Production installer transferred and verified the old plain .71 source build over real local TCP SSH/SFTP, activated its original `current.json`, initialized owner/profile/UID identity. The old daemon could not start: `DAEMON_START_FAILED` and `listen EPERM` on its isolated Unix socket. A preliminary long-path `EINVAL` was corrected to the short fixture path; one reviewed short-path attempt confirmed `EPERM`. No subsequent startup bypass/attempt was made.
2. Production probe against the retained original profile refused the published-pin mismatch (`SSH_VERSION_CONFLICT`), without changing the old installation or identity.
3. In a **separate fresh test profile**, the production .77 maintenance stage uploaded over SFTP, extracted and verified every manifest file and loaded the staged maintenance controller. Candidate digest matches the manifest above, `activated: false`. Original .71 `current.json` and identity were unchanged. This was staging only, not a source-to-target daemon switch.

Consequently the real automatic reconnect/upgrade, same-identity continuity across a live restart, completed/unresolved task preservation and busy/manual-disconnect behavior could not all be exercised against live daemons here. The corresponding existing fixtures exercise the gates; they must not be counted as real state continuity. A future full acceptance run needs the original verified release bundle (or an explicitly recognized and verified supported source artifact) and an environment allowing Unix-domain sockets. Then run the same production control path with a synthetic worker and inspect original task IDs/receipts and reconnect gates. No code was changed to make the old artifact pass the pin check.

### Regression evidence (cloud)

```sh
node --test --test-concurrency=1 desktop/tests/ssh-recovery-integration.test.cjs desktop/tests/ssh-state-recovery.test.cjs desktop/tests/ssh-compatibility.test.cjs desktop/tests/ssh-unsupported-replacement.test.cjs desktop/tests/ssh-security.test.cjs desktop/tests/daemon-maintenance.test.cjs
```

90 tests, 64 passed, 26 failed to establish their live daemon fixture, 0 skipped (lab log `ssh-maintenance-regression.log`). Twenty-five maintenance tests failed at `DAEMON_START_TIMEOUT`; fixture daemon log showed `listen EPERM` on the Unix socket. One SSH integration test failed directly at socket `listen EPERM`; this is a cloud test-environment restriction, not proof the product's Linux upgrade is broken. The 64 passed cases include suffix ordering, startup recovery for previously authorized stale connections, manual reconnect gates, stable operation ID/terminal/unknown handling, busy/identity/ownership protections, host-key and credential safety. The earlier Windows fixture evidence above is unchanged. No product logic changes were necessary on this evidence; no additional model requests were made.
