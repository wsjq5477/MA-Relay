import { useRef, useState } from "react";

const maxBytes = 32 * 1024;
const opening = "---\n";
const closing = "\n---\n";
const states = new Set(["pending", "publishing", "published", "deleting", "deleted"]);

type Preview = { bytes: number; published: boolean; sourceDeclared: boolean };
type State = Preview | "reading" | "oversize" | "invalid" | null;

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

  const { id, spaceId, state } = header as Record<string, unknown>;
  if (
    typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id) ||
    typeof spaceId !== "string" || !spaceId.trim() ||
    spaceId.length > 160 || spaceId.includes("\0") ||
    typeof state !== "string" || !states.has(state)
  ) {
    return "invalid";
  }

  return {
    bytes: bytes.byteLength,
    published: state === "published",
    sourceDeclared: Object.prototype.hasOwnProperty.call(header, "sourceRef"),
  };
}

export default function MarkdownNotePreview() {
  const picker = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const [state, setState] = useState<State>(null);

  const preview = state && typeof state === "object" ? state : null;
  const status = state === "reading" ? "正在读取本地文件。"
    : state === "oversize" ? "文件超过 32 KiB。"
    : state === "invalid" ? "无法预览此文件。"
    : "";

  return (
    <details className="settings-local-inspection">
      <summary>检查本地记忆 Markdown</summary>
      <section aria-label="记忆 Markdown 文件检查">
        <p>只读取选择的文件，显示字节数、声明状态及是否声明来源引用。不显示正文、不导入、不判断实际发布状态。</p>
        <input
          ref={picker}
          hidden
          aria-label="本地候选记忆 Markdown 文件"
          type="file"
          accept=".md,.markdown,text/markdown"
          onChange={async event => {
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
          }}
        />
        <button type="button" className="btn small" onClick={() => picker.current?.click()}>
          选择文件并预览
        </button>
        <div role="status">{status}</div>
        {preview && (
          <dl>
            <dt>格式</dt><dd>AgentBridge Markdown</dd>
            <dt>UTF-8 字节数</dt><dd>{preview.bytes}</dd>
            <dt>文件记录状态</dt><dd>{preview.published ? "已发布" : "其他状态"}</dd>
            <dt>来源引用</dt><dd>{preview.sourceDeclared ? "已声明，未验证" : "未声明"}</dd>
          </dl>
        )}
      </section>
    </details>
  );
}
