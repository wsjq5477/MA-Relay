import { useRef, useState } from "react";
import { MCP_OBSERVATION_TTL, mcpConnectionView } from "./mcp-connection-view";
import type { McpStatus } from "./types";

type Step = { id: string; text: string; observedAt?: string };
function stepsFor(status: McpStatus, now: number): Step[] {
  const view = mcpConnectionView(status, now);
  const { facts } = view;
  if (status.nativeTargetChanged) return [{ id: "target", text: "先核对原生配置目标；旧目标的加载和握手不能用于当前目标。" }];
  if (status.nativeSupport === false || facts.config === "unsupported") return [
    { id: "unsupported", text: "Bridge 无法管理此原生配置；请在原生客户端确认是否支持手动接入。" },
  ];
  if (status.conflict || status.evidence?.configError || facts.config === "conflict" || facts.config === "disabled")
    return [{ id: "config", text: "先在原生客户端核对配置、状态和条目归属；暂不依据它判断加载或握手。" }];
  if (facts.config !== "present") return [
    { id: "config", text: facts.config === "absent"
      ? "先确认是否需要为此 Agent 添加 Bridge MCP 配置。"
      : "先核对原生客户端里的 Bridge MCP 配置；当前没有可验证的配置记录。" },
  ];

  if (view.summary === "ready" && status.nativeProbeSupported !== false) return [];
  const steps: Step[] = [];
  if (facts.authorization !== "valid") steps.push({ id: "authorization", text: "核对该连接的授权；在授权有效前，不要用工具列表推断接入成功。" });
  if (facts.authorization === "revoked") return steps;
  if (status.nativeProbeSupported === false || facts.nativeLoad === "unsupported") {
    steps.push({ id: "native", text: "Bridge 不支持此 Agent 的原生验证；请在原生客户端手动核对加载与连接。" });
    return steps;
  }
  const observedAt = Date.parse(view.observedAt || "");
  const stale = status.evidence?.observation?.freshness === "stale";
  const expired = status.evidence?.observation?.freshness === "current"
    && Number.isFinite(observedAt) && now >= observedAt && now - observedAt > MCP_OBSERVATION_TTL;
  if (!view.fresh) steps.push({
    id: "freshness",
    text: expired
      ? "原生观测已过期；请在原生客户端重新核对加载和握手，不能把旧结果当成当前状态。"
      : stale
        ? "上次原生观测已失效；请在原生客户端重新核对当前目标的加载和握手。"
        : "没有当前原生观测；请在原生客户端核对加载和握手，Bridge 尚未验证结果。",
    observedAt: (stale || expired) && Number.isFinite(observedAt) && observedAt <= now
      ? new Date(observedAt).toISOString()
      : undefined,
  });
  else {
    if (facts.nativeLoad !== "loaded") steps.push({ id: "load", text: "在原生客户端重新加载配置，并核对是否列出 Bridge MCP。" });
    if (facts.connection !== "connected")
      steps.push({ id: "handshake", text: "确认加载后，在原生客户端核对 Bridge MCP 的握手状态。" });
  }
  if (view.fresh && facts.nativeLoad === "loaded" && facts.connection === "connected" && facts.authorization === "valid" && facts.tools !== "available")
    steps.push({ id: "tools", text: "握手后核对原生客户端的工具列表；Bridge 服务端的工具目录不代表 Agent 可用。" });
  return steps;
}

export default function McpRecoveryPlan({ status, now, dshProfile }: {
  status: McpStatus | null; now: number; dshProfile?: string;
}) {
  const [copyResult, setCopyResult] = useState<{ checklist: string; copied: boolean }>();
  const copyAttempt = useRef(0);
  if (!status) return null;
  const steps = stepsFor(status, now);
  const showDshReadback = dshProfile !== undefined && status.adapter === "dsh"
    && (status.profile?.trim() ?? "") === dshProfile
    && mcpConnectionView(status, now).facts.config === "present"
    && !steps.some(step => step.id === "target" || step.id === "unsupported" || step.id === "config");
  if (!steps.length && !showDshReadback) return null;
  const checklist = [
    "MCP 本地排查清单",
    "仅供人工核对。验收以实际结果为准。",
    ...steps.map((step, index) => `${index + 1}. ${step.text}`),
  ].join("\n");
  const currentCopy = copyResult?.checklist === checklist ? copyResult : undefined;
  return <details className="mcp-recovery-plan">
    <summary>{steps.length ? "查看排查顺序" : "核对 DSH 原会话回读"}</summary>
    {steps.length > 0 && <section aria-label="MCP 排查顺序">
      <p>以下步骤需要手动核对。展开不会运行检测或修改配置。</p>
      <ol>{steps.map(step => <li key={step.id}>
        {step.text}
        {step.observedAt && <> 上次观测时间 <time dateTime={step.observedAt}>{step.observedAt}</time>。</>}
      </li>)}</ol>
      <button className="btn small" type="button" onClick={async event => {
        const trigger = event.currentTarget, attempt = ++copyAttempt.current;
        let copied = true;
        setCopyResult(undefined);
        try { await navigator.clipboard.writeText(checklist); } catch { copied = false; }
        if (trigger.isConnected && copyAttempt.current === attempt) setCopyResult({ checklist, copied });
      }}>复制本地排查清单</button>
      <span role="status">{currentCopy && (currentCopy.copied ? "已复制到本机剪贴板。" : "请手动复制下方清单。")}</span>
      {currentCopy?.copied === false && <textarea readOnly aria-label="本地排查清单" value={checklist}
        onFocus={event => event.currentTarget.select()} />}
    </section>}
    {showDshReadback && <section aria-label="DSH 原会话回读验收">
      <p><strong>原会话回读：未验证</strong>。配置、握手和工具可用不代表结果回到了同一会话。</p>
      <ol>
        <li>确认 DSH 中打开的是发出原请求的会话。</li>
        <li>核对同一原请求的任务结果；未读到结果时，继续查原请求，不要重新派发。</li>
      </ol>
      <p>这里只显示手动验收步骤，不运行检测、不发送请求。</p>
    </section>}
  </details>;
}
