import { useRef, useState, type ChangeEvent } from "react";

const maxBytes = 32 * 1024;
const opening = "---\n";
const closing = "\n---\n";
const states = new Set(["pending", "publishing", "published", "deleting", "deleted"]);

type Source = { kind: "absent" | "invalid" } | { kind: "valid"; value: string };
type Preview = { bytes: number; id: string; spaceId: string; state: string; source: Source };
type State = Preview | "reading" | "oversize" | "invalid" | null;

const provenanceLabels = {
  identityMismatch: "不可评估：记录身份不一致",
  invalid: "审阅受阻：来源声明无效",
  absent: "证据不足：来源声明不完整",
  conflict: "需要复核：来源声明冲突",
  consistent: "可继续审阅：来源声明一致，真实性未验证",
};
type ProvenanceAssessment = keyof typeof provenanceLabels;

function assessProvenance(preview: Preview | null, candidate: Preview | null): ProvenanceAssessment | null {
  if (!preview || !candidate) return null;
  if (preview.id !== candidate.id || preview.spaceId !== candidate.spaceId) {
    return "identityMismatch";
  }

  const first = preview.source;
  const second = candidate.source;
  if (first.kind === "invalid" || second.kind === "invalid") return "invalid";
  if (first.kind !== "valid" || second.kind !== "valid") return "absent";
  return first.value === second.value ? "consistent" : "conflict";
}

const sourceLabels = {
  absent: "未声明",
  invalid: "声明无效",
  valid: "已声明，未验证",
};

function parseNote(bytes: ArrayBuffer): Preview | "invalid" {
  const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  if (!raw.startsWith(opening)) return "invalid";

  const headerEnd = raw.indexOf("\n", opening.length);
  if (headerEnd <= opening.length || !raw.startsWith(closing, headerEnd)) {
    return "invalid";
  }

  const headerText = raw.slice(opening.length, headerEnd);
  if (headerText.length > 4096) return "invalid";
  const header: unknown = JSON.parse(headerText);
  if (JSON.stringify(header) !== headerText) return "invalid";
  if (header === null || typeof header !== "object" || Array.isArray(header)) {
    return "invalid";
  }

  const { id, spaceId, state, sourceRef } = header as Record<string, unknown>;
  if (
    typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id) ||
    typeof spaceId !== "string" || !spaceId.trim() ||
    spaceId.length > 160 || spaceId.includes("\0") ||
    typeof state !== "string" || !states.has(state)
  ) {
    return "invalid";
  }

  let source: Source = { kind: "absent" };
  if (Object.prototype.hasOwnProperty.call(header, "sourceRef")) {
    source = typeof sourceRef === "string" && sourceRef.trim()
      ? { kind: "valid", value: sourceRef }
      : { kind: "invalid" };
  }

  return { bytes: bytes.byteLength, id, spaceId, state, source };
}

function useNoteSlot() {
  const picker = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const [state, setState] = useState<State>(null);

  const preview = state && typeof state === "object" ? state : null;
  const status = state === "reading" ? "正在读取本地文件。"
    : state === "oversize" ? "文件超过 32 KiB。"
    : state === "invalid" ? "无法预览此文件。"
    : "";

  async function read(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    const ticket = ++generation.current;
    const size = file.size;
    if (size > maxBytes) {
      setState("oversize");
      return;
    }

    setState("reading");
    let next: Preview | "invalid" = "invalid";
    try {
      const bytes = await file.slice(0, size).arrayBuffer();
      if (bytes.byteLength === size) next = parseNote(bytes);
    } catch {
      next = "invalid";
    }

    if (input.isConnected && ticket === generation.current) {
      setState(next);
    }
  }

  function reset() {
    ++generation.current;
    setState(null);
  }

  return { picker, preview, status, read, reset, empty: state === null };
}

export default function MarkdownNotePreview() {
  const first = useNoteSlot();
  const second = useNoteSlot();
  const preview = first.preview;
  const candidate = second.preview;
  const provenance = assessProvenance(preview, candidate);

  return (
    <details className="settings-local-inspection">
      <summary>检查本地记忆 Markdown</summary>
      <section aria-label="记忆 Markdown 文件检查">
        <p>只读取选择的文件，显示字节数、声明状态及是否声明来源引用。不显示正文、不导入、不判断实际发布状态。</p>
        <input
          ref={first.picker}
          hidden
          aria-label="本地候选记忆 Markdown 文件"
          type="file"
          accept=".md,.markdown,text/markdown"
          onChange={first.read}
        />
        <button type="button" className="btn small" onClick={() => first.picker.current?.click()}>
          选择文件并预览
        </button>
        <button type="button" className="btn small" disabled={first.empty} onClick={first.reset}>
          清除预览文件
        </button>
        <div role="status">{first.status}</div>
        {preview && (
          <dl>
            <dt>格式</dt><dd>AgentBridge Markdown</dd>
            <dt>UTF-8 字节数</dt><dd>{preview.bytes}</dd>
            <dt>文件记录状态</dt><dd>{preview.state === "published" ? "已发布" : "其他状态"}</dd>
            <dt>来源引用</dt><dd>{sourceLabels[preview.source.kind]}</dd>
          </dl>
        )}
        <section aria-label="版本对比">
          <input
            ref={second.picker}
            hidden
            aria-label="本地对比记忆 Markdown 文件"
            type="file"
            accept=".md,.markdown,text/markdown"
            onChange={second.read}
          />
          <button type="button" className="btn small" onClick={() => second.picker.current?.click()}>
            选择对比文件
          </button>
          <button type="button" className="btn small" disabled={second.empty} onClick={second.reset}>
            清除对比文件
          </button>
          <div role="status">{second.status}</div>
          <div aria-live="polite">
            {provenance && <p>{provenanceLabels[provenance]}</p>}
            {preview && candidate && (
              preview.id === candidate.id && preview.spaceId === candidate.spaceId ? (
                <dl>
                  <dt>文件记录状态对比</dt>
                  <dd>{preview.state === candidate.state ? "声明状态相同" : "声明状态不同"}</dd>
                  {preview.source.kind === "valid" && candidate.source.kind === "valid" ? (
                    <>
                      <dt>来源引用对比</dt>
                      <dd>{preview.source.value === candidate.source.value ? "来源声明相同" : "来源声明不同"}</dd>
                    </>
                  ) : (
                    <>
                      <dt>首个文件的来源引用</dt><dd>{sourceLabels[preview.source.kind]}</dd>
                      <dt>对比文件的来源引用</dt><dd>{sourceLabels[candidate.source.kind]}</dd>
                    </>
                  )}
                </dl>
              ) : <p>所选文件无法比较。</p>
            )}
          </div>
        </section>
      </section>
    </details>
  );
}
