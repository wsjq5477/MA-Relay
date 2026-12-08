const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  path = require("node:path");
process.env.TSX_TSCONFIG_PATH = path.resolve(__dirname, "../tsconfig.json");
const { require: requireTsx } = require("tsx/cjs/api");
const {
  mcpConnectionView: view,
  mcpConnectionActions: actions,
  mcpDisplayMessage,
} = requireTsx("../src/mcp-connection-view.ts", __filename);
const now = Date.parse("2026-11-03T08:00:00Z");
const facts = {
  config: "present",
  authorization: "valid",
  nativeLoad: "loaded",
  connection: "connected",
  tools: "available",
  ownership: "bridge",
};
const status = (extra = {}) => ({
  nodeId: "fixture",
  adapter: "claude",
  installed: true,
  enabled: true,
  conflict: false,
  state: "installed",
  configPath: "/fixture/.claude.json",
  facts: { ...facts },
  evidence: {
    configPath: "/fixture/.claude.json",
    nativeProbe: { kind: "native-list", outcome: "connected" },
    observation: {
      freshness: "current",
      observedAt: new Date(now - 1000).toISOString(),
    },
  },
  ...extra,
});
const node = {
  nodeId: "fixture",
  adapter: "claude",
  connected: true,
  online: true,
  executionSupported: true,
  connectionCapabilities: { nativeMcpConfig: true, mcpClient: true },
  capabilitySource: { kind: "static-adapter", adapterId: "claude" },
};

test("native MCP handshake requires current connection evidence", () => {
  const handshake = (result) =>
    result.checks.find(({ label }) => label === "原生 MCP 握手");
  const unknown = { label: "原生 MCP 握手", value: "未验证", tone: "unknown" };
  for (const [connection, value, tone] of [
    ["connected", "已连接", "ok"],
    ["disconnected", "未连接", "failed"],
    ["unknown", "未验证", "unknown"],
  ]) {
    const current = status({ facts: { ...facts, connection } });
    assert.deepEqual(handshake(view(current, now)), { ...unknown, value, tone });
    assert.deepEqual(handshake(view(current, now + 60000)), unknown);
  }
  for (const extra of [
    { evidence: undefined },
    { nativeTargetChanged: true },
    { nativeProbeSupported: false },
    { nativeSupport: false },
  ])
    assert.deepEqual(handshake(view(status(extra), now)), unknown);

  const revoked = status({
    facts: { ...facts, authorization: "revoked", connection: "revoked" },
  });
  for (const at of [now, now + 60000]) {
    const result = view(revoked, at);
    assert.deepEqual(handshake(result), unknown);
    assert.equal(
      result.checks.find(({ label }) => label === "连接授权")?.value,
      "已撤销",
    );
  }
});

test("all four summaries follow independent config, authorization and current native evidence", () => {
  assert.equal(
    view(
      status({
        installed: false,
        state: "absent",
        facts: { ...facts, config: "absent", authorization: "revoked" },
      }),
      now,
    ).summary,
    "unconfigured",
  );
  assert.equal(
    view(
      status({
        facts: {
          ...facts,
          nativeLoad: "unknown",
          connection: "unknown",
          tools: "unknown",
        },
      }),
      now,
    ).summary,
    "configured",
  );
  assert.equal(view(status(), now).summary, "ready");
  assert.equal(
    view(status({ facts: { ...facts, connection: "disconnected" } }), now)
      .summary,
    "failed",
  );
});
test("Bridge-side stdio tools never stand in for tools visible to the native Agent", () => {
  const original = status();
  original.evidence.toolsProbe = {
    kind: "bridge-stdio",
    outcome: "available",
    toolCount: 7,
  };
  const result = view(original, now);
  assert.equal(result.summary, "configured");
  assert.equal(result.facts.tools, "unknown");
  assert.equal(original.facts.tools, "available");
});
test("TTL, stale/unknown bindings, missing dates and future clocks cannot keep native success", () => {
  for (const observation of [
    undefined,
    { freshness: "stale", observedAt: new Date(now - 1).toISOString() },
    { freshness: "unknown", observedAt: new Date(now - 1).toISOString() },
    { freshness: "current" },
    { freshness: "current", observedAt: "bad-date" },
    { freshness: "current", observedAt: new Date(now - 60001).toISOString() },
    { freshness: "current", observedAt: new Date(now + 1).toISOString() },
  ]) {
    const result = view(status({ evidence: { observation } }), now);
    assert.equal(result.summary, "configured");
    assert.equal(result.facts.nativeLoad, "unknown");
    assert.equal(result.facts.connection, "unknown");
    assert.equal(result.facts.tools, "unknown");
  }
  assert.equal(view(status(), now + 60000).summary, "configured");
});
test("unknown/unavailable automatic probes are unverified, not falsely failed or ready", () => {
  for (const extra of [
    { nativeProbeSupported: false },
    { nativeSupport: false },
  ]) {
    const result = view(status(extra), now);
    assert.equal(result.summary, "configured");
    assert.equal(result.checks[2].value, "未验证");
    assert.equal(result.facts.tools, "unknown");
  }
  const legacy = view(status({ facts: undefined, evidence: undefined }), now);
  assert.equal(legacy.summary, "configured");
  assert(legacy.checks.every((x) => x.tone === "unknown"));
});
test("config changes and explicit revocation override formerly good native observations", () => {
  assert.equal(
    view(status({ nativeTargetChanged: true }), now).summary,
    "failed",
  );
  for (const config of ["conflict", "disabled"])
    assert.equal(
      view(status({ facts: { ...facts, config } }), now).summary,
      "failed",
    );
  assert.equal(
    view(
      status({ enabled: false, facts: { ...facts, authorization: "revoked" } }),
      now,
    ).summary,
    "failed",
  );
});
test("each remaining native failure requires current evidence, and input is never mutated", () => {
  for (const dimension of [
    { nativeLoad: "not_loaded" },
    { connection: "disconnected" },
    { tools: "unavailable" },
  ]) {
    const original = status({ facts: { ...facts, ...dimension } }),
      copy = structuredClone(original);
    assert.equal(view(original, now).summary, "failed");
    assert.equal(view(original, now + 60001).summary, "configured");
    assert.deepEqual(original, copy);
  }
});
test("capability, disabled config, target, external ownership and OpenDesk lifecycle gate actions", () => {
  const absent = status({
    installed: false,
    enabled: false,
    state: "absent",
    facts: { ...facts, config: "absent" },
  });
  assert.equal(actions(node, absent).canInstall, true);
  assert.equal(actions(node, status()).canInstall, false);
  assert.equal(
    actions(node, { ...absent, facts: { ...facts, config: "disabled" } })
      .canInstall,
    false,
  );
  assert.equal(
    actions(node, { ...absent, nativeTargetChanged: true }).canInstall,
    false,
  );
  assert.equal(actions(node, absent, true).canInstall, false);
  assert.equal(actions({ ...node, online: false }, absent).canInstall, false);
  assert.equal(
    actions(node, status({ facts: { ...facts, ownership: "external" } }))
      .canRemove,
    false,
  );
  assert.equal(
    actions(node, status({ facts: { ...facts, ownership: "external" } }))
      .canRevoke,
    true,
  );
  for (const value of [false, null]) {
    const n = { ...node, connectionCapabilities: { nativeMcpConfig: value } };
    assert.equal(actions(n, absent).canInstall, false);
    assert.equal(actions(n, absent).probeSupported, false);
  }
  const desk = {
    ...node,
    adapter: "opendesk-desktop",
    connected: false,
    capabilitySource: { kind: "static-adapter", adapterId: "opendesk-desktop" },
  };
  assert.equal(actions(desk, absent).canInstall, false);
  assert.equal(
    actions(desk, { ...absent, lifecycle: { safeToWrite: true } }).canInstall,
    true,
  );
  assert.equal(actions(desk, status()).probeSupported, false);
});
test("revocation without native cleanup keeps remove while a fully removed entry can be installed again", () => {
  const revoked = status({
    installed: false,
    enabled: false,
    state: "revoked_config_pending",
    facts: { ...facts, authorization: "revoked" },
  });
  assert.equal(actions(node, revoked).canRemove, true);
  assert.equal(actions(node, revoked).canRevoke, false);
  const removed = {
    ...revoked,
    state: "absent",
    facts: { ...revoked.facts, config: "absent" },
  };
  assert.equal(view(removed, now).summary, "unconfigured");
  assert.equal(actions(node, removed).canInstall, true);
});
test("diagnostic display redacts common native secret formats without altering a public path", () => {
  for (const text of [
    "Bearer fixture-secret-value",
    "token=fixture-secret-value",
    "password:fixture-secret-value",
    "https://fixture-user:fixture-secret-value@example.test",
    "sk-abcdefghijklmnopqrst",
  ])
    assert(
      !mcpDisplayMessage(text).includes("fixture-secret-value") &&
        !mcpDisplayMessage(text).includes("sk-abcdefghijklmnopqrst"),
    );
  assert.equal(
    mcpDisplayMessage("/fixture/.claude.json"),
    "/fixture/.claude.json",
  );
});

const nextStep = (value, at = now) =>
  view(value, at).nextStep;

test("MCP next step prioritizes target, configuration and authorization evidence", () => {
  assert.equal(
    nextStep(status({ nativeTargetChanged: true, conflict: true })),
    "请先核对当前 Agent 的原生配置目标。",
  );
  assert.equal(
    nextStep(status({ facts: { ...facts, config: "conflict", ownership: "external" } })),
    "请在原生客户端核对 MCP 配置及条目归属。",
  );
  assert.equal(
    nextStep(status({ facts: { ...facts, config: "disabled" } })),
    "请在原生配置中核对该条目是否应启用。",
  );
  assert.equal(
    nextStep(status({ facts: { ...facts, authorization: "revoked", nativeLoad: "not_loaded" } }), now + 60001),
    "如需调用，请先核对当前连接授权。",
  );
  assert.equal(
    nextStep(status({ facts: { ...facts, authorization: "unknown" } })),
    "请核对当前连接授权。",
  );
});

test("MCP next step uses current native facts and falls back to manual verification", () => {
  const manual = "请在原生客户端核对 MCP 加载、连接和工具。";
  for (const [dimension, expected] of [
    [{ nativeLoad: "not_loaded" }, "请在原生客户端重新加载 MCP 配置后核对。"],
    [{ connection: "disconnected" }, "请在原生客户端查看 MCP 连接详情。"],
    [{ tools: "unavailable" }, "请在原生客户端核对 MCP 工具列表。"],
  ]) {
    const current = status({ facts: { ...facts, ...dimension } });
    assert.equal(nextStep(current), expected);
    assert.equal(nextStep(current, now + 60001), manual);
  }
  assert.equal(nextStep(status({ nativeProbeSupported: false })), manual);
  const bridgeOnly = status();
  bridgeOnly.evidence.toolsProbe = { kind: "bridge-stdio", outcome: "available" };
  assert.equal(nextStep(bridgeOnly), manual);
  assert.equal(nextStep(status({ facts: { ...facts, nativeLoad: "reload_required" } })),
    "请在原生客户端重新加载 MCP 配置后核对。");
});

test("MCP next step is omitted for a ready client, absent config or a legacy response", () => {
  assert.equal(nextStep(status()), undefined);
  assert.equal(nextStep(status({ facts: { ...facts, config: "absent" } })), undefined);
  assert.equal(nextStep(status({ facts: undefined, evidence: undefined })), undefined);
  assert.equal(nextStep(null), undefined);
});
