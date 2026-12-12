import type { AgentNode, McpFacts, McpStatus } from "./types";
import {
  canConfigureMcp,
  connectionCapability,
} from "./connection-capabilities";

export type McpSummary = "unconfigured" | "configured" | "ready" | "failed";
export type McpCheckTone = "ok" | "unknown" | "failed";
export interface McpCheck {
  label: string;
  value: string;
  tone: McpCheckTone;
}
export const MCP_OBSERVATION_TTL = 60_000;

export function mcpConnectionActions(
  node: AgentNode,
  status: McpStatus | null,
  disabled = false,
) {
  const boundary = connectionCapability(node, "nativeMcpConfig");
  const configurable = canConfigureMcp(node),
    unsupported = status?.nativeSupport === false;
  const openDesk = node.adapter === "opendesk-desktop";
  const installed =
    status?.installed ||
    status?.enabled ||
    status?.state === "revoked_config_pending" ||
    status?.facts?.config === "disabled";
  const canExport = configurable || boundary === false;
  return {
    canExport,
    canRevoke: canExport && !!status?.enabled,
    canRemove:
      configurable &&
      !unsupported &&
      !!installed &&
      status?.state !== "unsupported" &&
      status?.facts?.ownership !== "external",
    probeSupported:
      boundary === true &&
      !unsupported &&
      !openDesk &&
      status?.nativeProbeSupported !== false,
    canInstall:
      configurable &&
      !unsupported &&
      !!status &&
      !status.conflict &&
      !status.installed &&
      !status.nativeTargetChanged &&
      status.facts?.config !== "disabled" &&
      !disabled &&
      node.online &&
      (node.connected || openDesk) &&
      (!openDesk || status.lifecycle?.safeToWrite === true) &&
      status.state !== "unsupported",
  };
}

function mcpNextStep(status: McpStatus | null, facts: McpFacts) {
  if (!status) return;
  if (status.nativeTargetChanged) return "请先核对当前 Agent 的原生配置目标。";
  if (status.conflict || status.evidence?.configError || facts.config === "conflict")
    return "请在原生客户端核对 MCP 配置及条目归属。";
  if (facts.config === "disabled") return "请在原生配置中核对该条目是否应启用。";
  if (facts.authorization === "revoked" || facts.tools === "unauthorized")
    return "如需调用，请先核对当前连接授权。";

  if (facts.config !== "present") return;
  if (facts.nativeLoad === "not_loaded" || facts.nativeLoad === "reload_required")
    return "请在原生客户端重新加载 MCP 配置后核对。";
  if (facts.connection === "disconnected")
    return "请在原生客户端查看 MCP 连接详情。";
  if (facts.tools === "unavailable")
    return "请在原生客户端核对 MCP 工具列表。";
  if (facts.authorization === "unknown") return "请核对当前连接授权。";
  if (
    facts.nativeLoad !== "loaded" ||
    facts.connection !== "connected" ||
    facts.tools !== "available"
  )
    return "请在原生客户端核对 MCP 加载、连接和工具。";
}

/** Presentation only. Config, authorization and native observations never substitute for one another. */
export function mcpConnectionView(status: McpStatus | null, now = Date.now()) {
  const observation = status?.evidence?.observation;
  const observedAt = Date.parse(observation?.observedAt || "");
  const freshness =
    observation?.freshness === "stale"
      ? "stale"
      : observation?.freshness === "current" && Number.isFinite(observedAt) && now >= observedAt
        ? (now - observedAt <= MCP_OBSERVATION_TTL ? "current" : "expired")
        : "unverified";
  const fresh = freshness === "current";
  const facts: McpFacts = {
    config: "unknown",
    authorization: "unknown",
    nativeLoad: "unknown",
    connection: "unknown",
    tools: "unknown",
    ownership: "unconfirmed",
    ...status?.facts,
  };
  // A legacy payload proves neither native loading nor connection. Stale positive
  // and negative native observations both lose authority; revocation stays valid.
  if (!fresh || status?.nativeTargetChanged) {
    if (
      facts.nativeLoad !== "unsupported" &&
      facts.nativeLoad !== "reload_required"
    )
      facts.nativeLoad = "unknown";
    facts.connection =
      facts.authorization === "revoked" ? "revoked" : "unknown";
    facts.tools =
      facts.authorization === "revoked" ? "unauthorized" : "unknown";
  }
  if (
    status?.nativeProbeSupported === false ||
    status?.nativeSupport === false
  ) {
    facts.nativeLoad = "unsupported";
    facts.connection =
      facts.authorization === "revoked" ? "revoked" : "unknown";
    facts.tools =
      facts.authorization === "revoked" ? "unauthorized" : "unknown";
  }
  // The current adapter may project a Bridge-side stdio directory as `available`.
  // It is diagnostic server evidence, never proof of tools seen by the native Agent.
  if (
    status?.evidence?.toolsProbe?.kind === "bridge-stdio" &&
    facts.tools === "available"
  )
    facts.tools = "unknown";
  const configError =
    !!status?.conflict ||
    !!status?.evidence?.configError ||
    !!status?.nativeTargetChanged ||
    ["conflict", "disabled"].includes(facts.config);
  const nativeError =
    fresh &&
    (facts.nativeLoad === "not_loaded" ||
      facts.connection === "disconnected" ||
      facts.tools === "unavailable");
  const configured =
    facts.config === "present" ||
    status?.installed === true ||
    status?.state === "installed" ||
    status?.state === "revoked_config_pending";
  let summary: McpSummary = "configured";
  if (configError) summary = "failed";
  else if (
    facts.config === "absent" ||
    (!status?.facts && ["absent", "exported"].includes(status?.state || ""))
  )
    summary = "unconfigured";
  else if (
    facts.authorization === "revoked" ||
    facts.tools === "unauthorized" ||
    nativeError
  )
    summary = "failed";
  else if (
    fresh &&
    facts.config === "present" &&
    facts.authorization === "valid" &&
    facts.nativeLoad === "loaded" &&
    facts.connection === "connected" &&
    facts.tools === "available"
  )
    summary = "ready";
  const configLabels: Record<McpFacts["config"], string> = {
    present: "已写入",
    absent: "未配置",
    disabled: "已禁用",
    conflict: "配置冲突",
    unsupported: "不支持管理",
    unknown: "未验证",
  };
  const ownershipLabel: Record<McpFacts["ownership"], string> = {
    bridge: "AgentBridge 管理",
    external: "外部配置",
    unconfirmed: "来源未确认",
  };
  const checks: McpCheck[] = [
    {
      label: "MCP 配置",
      value: configLabels[facts.config],
      tone:
        facts.config === "present" ? "ok" : configError ? "failed" : "unknown",
    },
    {
      label: "连接授权",
      value:
        facts.authorization === "valid"
          ? "有效"
          : facts.authorization === "revoked"
            ? "已撤销"
            : "未验证",
      tone:
        facts.authorization === "valid"
          ? "ok"
          : facts.authorization === "revoked"
            ? "failed"
            : "unknown",
    },
    {
      label: "Agent 加载",
      value: (
        {
          loaded: "已加载",
          not_loaded: "未加载",
          reload_required: "待重新加载",
          unsupported: "未验证",
          unknown: "未验证",
        } as const
      )[facts.nativeLoad],
      tone:
        facts.nativeLoad === "loaded"
          ? "ok"
          : facts.nativeLoad === "not_loaded"
            ? "failed"
            : "unknown",
    },
    {
      label: "原生 MCP 握手",
      value:
        facts.connection === "connected"
          ? "已连接"
          : facts.connection === "disconnected"
            ? "未连接"
            : "未验证",
      tone:
        facts.connection === "connected"
          ? "ok"
          : facts.connection === "disconnected"
            ? "failed"
            : "unknown",
    },
    {
      label: "工具可用性",
      value: (
        {
          available: "可用",
          unauthorized: "未授权",
          unavailable: "不可用",
          unknown: "未验证",
        } as const
      )[facts.tools],
      tone:
        facts.tools === "available"
          ? "ok"
          : ["unauthorized", "unavailable"].includes(facts.tools)
            ? "failed"
            : "unknown",
    },
  ];
  const nextStep = mcpNextStep(status, facts);
  return {
    summary,
    facts,
    ownershipLabel: ownershipLabel[facts.ownership],
    checks,
    nextStep,
    fresh,
    freshness,
    configured,
    observedAt: observation?.observedAt,
  };
}

/** Defensive display redaction; raw native configuration is never rendered. */
export function mcpDisplayMessage(message: string) {
  return message
    .replace(/\bBearer\s+\S+/gi, "Bearer [已隐藏]")
    .replace(
      /((?:token|password|secret|api[_-]?key)\s*[=:]\s*)["']?[^\s,"';]+/gi,
      "$1[已隐藏]",
    )
    .replace(/\bsk-[A-Za-z0-9_-]{12,}/g, "[已隐藏]")
    .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/g, "$1[已隐藏]@");
}
