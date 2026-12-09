import { useRef, useState } from "react";

const maxBytes = 4 * 1024;
const fields = new Set(["schemaVersion", "kind", "id", "name", "version", "protocol"]);

type Protocol = "basic-memory-v1" | "agentbridge-memory-v1";
type Preview = { id: string; version: string; protocol: Protocol };
type State = Preview | "reading" | "oversize" | "invalid" | null;

const preparation = {
  "basic-memory-v1": {
    fields: "本地程序、专用配置目录和项目名称",
    tools: ["bm_read", "bm_write", "bm_search", "bm_delete"],
  },
  "agentbridge-memory-v1": {
    fields: "本地程序和参数列表（最多 16 项）",
    tools: ["note_read", "note_write", "note_search", "note_delete"],
  },
} satisfies Record<Protocol, { fields: string; tools: string[] }>;

function parseManifest(bytes: ArrayBuffer): Preview | "oversize" | "invalid" {
  if (bytes.byteLength > maxBytes) return "oversize";

  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const value: unknown = JSON.parse(raw);
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return "invalid";
    }

    const keys = Object.keys(value);
    if (keys.length !== fields.size || keys.some(key => !fields.has(key))) {
      return "invalid";
    }

    const { schemaVersion, kind, id, name, version, protocol } =
      value as Record<string, unknown>;
    if (
      schemaVersion !== 1 ||
      kind !== "memory" ||
      typeof id !== "string" ||
      !/^[a-z][a-z0-9-]{0,47}$/.test(id) ||
      id === "markdown" ||
      id === "sqlite" ||
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 80 ||
      typeof version !== "string" ||
      !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version) ||
      (protocol !== "basic-memory-v1" && protocol !== "agentbridge-memory-v1")
    ) {
      return "invalid";
    }

    // A valid flat manifest has exactly six colons outside JSON strings.
    // A duplicate adds a colon even if its key uses escapes or its value is identical.
    let members = 0;
    for (const [token] of raw.matchAll(/"(?:[^"\\]|\\[\s\S])*"|:/g)) {
      if (token === ":" && ++members > fields.size) return "invalid";
    }

    return { id, version, protocol };
  } catch {
    return "invalid";
  }
}

export default function MemoryManifestPreview() {
  const picker = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const [state, setState] = useState<State>(null);

  const preview = state && typeof state === "object" ? state : null;
  const status = state === "reading" ? "正在读取本地清单。"
    : state === "oversize" ? "文件超过 4 KiB，未读取内容。"
    : state === "invalid" ? "无法预览：清单不符合支持的格式。"
    : preview ? "本次预览未安装或验证提供方。实际安装状态未知。"
    : "";

  return (
    <details className="settings-local-inspection" style={{ minWidth: 0 }}>
      <summary>预览记忆提供方清单</summary>
      <section aria-label="记忆提供方清单离线预览" style={{ overflowWrap: "anywhere" }}>
        <p>在本地离线查看清单声明的标识、版本和协议。</p>
        <input
          ref={picker}
          hidden
          aria-label="本地记忆清单文件"
          type="file"
          accept=".json,application/json"
          onChange={async event => {
            const input = event.currentTarget;
            const file = input.files?.[0];
            input.value = "";
            if (!file) return;

            const ticket = ++generation.current;
            if (file.size > maxBytes) {
              setState("oversize");
              return;
            }

            setState("reading");
            let next: Preview | "oversize" | "invalid";
            try {
              next = parseManifest(await file.arrayBuffer());
            } catch {
              next = "invalid";
            }

            if (input.isConnected && ticket === generation.current) {
              setState(next);
            }
          }}
        />
        <button type="button" className="btn small" onClick={() => picker.current?.click()}>
          选择清单并预览
        </button>
        <div role="status">{status && <p>{status}</p>}</div>
        {preview && <details>
          <summary>查看提供方接入前准备</summary>
          <section aria-label="提供方接入前准备">
            <p>所声明的契约要求本地 MCP stdio；此处不检测程序、安装或运行状态。</p>
            <p>未来登记时需准备：{preparation[preview.protocol].fields}。</p>
            <p>需核对的工具：{preparation[preview.protocol].tools.join("、")}。</p>
          </section>
        </details>}
        {preview && (
          <dl>
            <dt>提供方标识</dt><dd>{preview.id}</dd>
            <dt>版本</dt><dd>{preview.version}</dd>
            <dt>声明协议</dt><dd>{preview.protocol}</dd>
          </dl>
        )}
      </section>
    </details>
  );
}
