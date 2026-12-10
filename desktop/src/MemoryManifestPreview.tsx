import { useRef, useState } from "react";

const maxBytes = 4 * 1024;
const fields = new Set(["schemaVersion", "kind", "id", "name", "version", "protocol"]);

const protocols = ["basic-memory-v1", "agentbridge-memory-v1"] as const;
type Protocol = (typeof protocols)[number];
type Preview = { id: string; version: string; protocol: Protocol };
type State = (Preview & { selection: number }) | "reading" | "oversize" | "invalid" | null;

const protocolRoles = {
  "basic-memory-v1": "Basic Memory 专用接入",
  "agentbridge-memory-v1": "可移植适配器接入",
} satisfies Record<Protocol, string>;

const useCases = [
  ["lookup", "查找（搜索和读取）"],
  ["contribution", "贡献（写入）"],
  ["removal", "移除（删除）"],
] as const;
type UseCase = (typeof useCases)[number][0];

const preparation = {
  "basic-memory-v1": {
    fields: "本地程序、专用配置目录和项目名称",
    tools: {
      lookup: ["bm_search", "bm_read"],
      contribution: ["bm_write"],
      removal: ["bm_delete"],
    },
  },
  "agentbridge-memory-v1": {
    fields: "本地程序和参数列表（最多 16 项）",
    tools: {
      lookup: ["note_search", "note_read"],
      contribution: ["note_write"],
      removal: ["note_delete"],
    },
  },
} satisfies Record<
  Protocol,
  { fields: string; tools: Record<UseCase, readonly string[]> }
>;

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
  const example = useRef<HTMLTextAreaElement>(null);
  const generation = useRef(0);
  const [state, setState] = useState<State>(null);

  const [exampleProtocol, setExampleProtocol] = useState<Protocol>(protocols[0]);
  const exampleJson = JSON.stringify({
    schemaVersion: 1,
    kind: "memory",
    id: "example-memory",
    name: "Example Memory",
    version: "1.0.0",
    protocol: exampleProtocol,
  }, null, 2);
  const preview = state && typeof state === "object" ? state : null;
  const requirements = preview && preparation[preview.protocol];
  const exampleRequirements = preview && preview.protocol !== exampleProtocol
    ? preparation[exampleProtocol]
    : null;
  const status = state === "reading" ? "正在读取本地清单。"
    : state === "oversize" ? "文件超过 4 KiB，未读取内容。"
    : state === "invalid" ? "无法预览：清单不符合支持的格式。"
    : preview ? "本次仅校验清单格式。实际安装状态未知，工具可用性未检测，操作权限未验证。"
    : "";

  return (
    <details className="settings-local-inspection" style={{ minWidth: 0 }}>
      <summary>预览记忆提供方清单</summary>
      <section aria-label="记忆提供方清单离线预览" style={{ overflowWrap: "anywhere" }}>
        <p>在本地离线查看清单声明的标识、版本和协议。</p>
        <details>
          <summary>查看示例清单</summary>
          <section aria-label="内置示例清单">
            <p>内置示例，未安装。选中后可用系统复制。</p>
            <label>
              示例协议
              <select
                value={exampleProtocol}
                onChange={event => {
                  setExampleProtocol(protocols[event.currentTarget.selectedIndex] ?? protocols[0]);
                }}
              >
                {protocols.map(protocol => <option key={protocol}>{protocol}</option>)}
              </select>
            </label>
            {preview && (
              <section aria-label="清单协议对照">
                <dl>
                  <dt>当前清单的协议角色</dt>
                  <dd>{protocolRoles[preview.protocol]}</dd>
                  <dt>所选示例的协议角色</dt>
                  <dd>{protocolRoles[exampleProtocol]}</dd>
                </dl>
                <p>{preview.protocol === exampleProtocol
                  ? "声明协议与示例一致。"
                  : "声明协议与示例不同。"}</p>
              </section>
            )}
            <textarea
              ref={example}
              aria-label="示例 JSON"
              readOnly
              spellCheck={false}
              rows={8}
              value={exampleJson}
              style={{ display: "block", width: "100%", boxSizing: "border-box" }}
            />
            <button type="button" className="btn small" onClick={() => {
              example.current?.focus();
              example.current?.select();
            }}>
              选中示例 JSON
            </button>
          </section>
        </details>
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
              setState(typeof next === "object" ? { ...next, selection: ticket } : next);
            }
          }}
        />
        <button type="button" className="btn small" onClick={() => picker.current?.click()}>
          选择清单并预览
        </button>
        <div role="status">{status && <p>{status}</p>}</div>
        {preview && requirements && <details key={preview.selection}>
          <summary>对照接入准备与最少工具</summary>
          <section aria-label="提供方接入前准备">
            <p>所声明的协议要求本地 MCP stdio。</p>
            <p>清单需准备：{requirements.fields}。</p>
            {exampleRequirements && <p>示例需准备：{exampleRequirements.fields}。</p>}
            <table
              aria-label={exampleRequirements
                ? `协议要求的最少工具，清单：${protocolRoles[preview.protocol]}，示例：${protocolRoles[exampleProtocol]}`
                : `协议要求的最少工具，清单：${protocolRoles[preview.protocol]}`}
            >
              <thead>
                <tr><th scope="col">用途</th><th scope="col">协议要求的最少工具</th></tr>
              </thead>
              <tbody>
                {useCases.map(([key, label]) => (
                  <tr key={key}>
                    <th scope="row">{label}</th>
                    <td>
                      <div>{exampleRequirements && "清单："}{requirements.tools[key].join("、")}</div>
                      {exampleRequirements && (
                        <div>示例：{exampleRequirements.tools[key].join("、")}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
