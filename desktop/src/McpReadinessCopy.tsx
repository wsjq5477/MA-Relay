import { useLayoutEffect, useRef, useState } from "react";
import { MCP_OBSERVATION_TTL, mcpConnectionView } from "./mcp-connection-view";
import type { McpStatus } from "./types";

function supportText(status: McpStatus | null, now: number) {
  const summary = mcpConnectionView(status, now).summary;
  const readiness = summary === "unconfigured" ? "尚未配置" : summary === "ready" ? "接入正常"
    : summary === "failed" ? "接入存在异常" : "未确认";
  const observation = status?.evidence?.observation;
  const at = Date.parse(observation?.observedAt || "");
  const valid = observation?.freshness === "current" && Number.isFinite(at) && now >= at;
  const stale =
    status?.nativeTargetChanged ||
    observation?.freshness === "stale" ||
    (valid && now - at > MCP_OBSERVATION_TTL);
  const unmeasured =
    status?.nativeProbeSupported === false || status?.nativeSupport === false;
  const freshness = stale ? "已过期或失效"
    : unmeasured ? "未测量" : valid ? "当前" : "不可用";
  return ["Bridge MCP 就绪状态", "整体：" + readiness, "原生观测：" + freshness].join("\n");
}

export default function McpReadinessCopy({ status, now }: { status: McpStatus | null; now: number }) {
  const text = supportText(status, now);
  const [feedback, setFeedback] = useState<{ text: string; copied: boolean } | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const attempt = useRef(0);
  useLayoutEffect(() => {
    attempt.current++;
    setFeedback(null);
  }, [text]);
  const result = feedback?.text === text ? feedback : null;
  return <details className="mcp-readiness-copy">
    <summary>脱敏就绪摘要</summary>
    <p>只包含就绪和观测状态，不包含配置路径或其他诊断内容。</p>
    <textarea aria-label="MCP 脱敏就绪摘要" ref={field} rows={3} value={text} readOnly />
    <button className="btn small" type="button" onClick={async event => {
      const trigger=event.currentTarget, current=++attempt.current;
      setFeedback(null);
      let copied=true;
      try { await navigator.clipboard.writeText(text); } catch { copied=false; }
      if (!trigger.isConnected || current !== attempt.current || field.current?.value !== text) return;
      setFeedback({text, copied});
      if (!copied && document.activeElement === trigger) { field.current.focus(); field.current.select(); }
    }}>复制 MCP 就绪状态</button>
    <p role="status">{result && (result.copied ? "已复制 Bridge MCP 就绪状态。" : "复制失败，请从摘要字段手动复制。")}</p>
  </details>;
}
