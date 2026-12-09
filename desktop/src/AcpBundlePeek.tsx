import { useRef, useState } from "react";

const expectedFiles = ["adapter.cjs", "launch.example.json", "README.md", "smoke.cjs"] as const;
const maxBundle = 4 * 1024 * 1024;
const maxSource = 128 * 1024;
type ArtifactOverview = { name: (typeof expectedFiles)[number]; bytes: number; missingContent: boolean };
type Overview = { id: string; version: string; files: readonly ArtifactOverview[] };
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
function boundedDepth(text: string): boolean {
  let depth = 0, quoted = false, escape = false;
  for (const char of text) {
    if (quoted) {
      if (escape) escape = false;
      else if (char === "\\") escape = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === "{" || char === "[") { if (++depth > 10) return false; }
    else if (char === "}" || char === "]") { if (--depth < 0) return false; }
  }
  return !quoted && depth === 0;
}

export function previewAcpBundle(source: Uint8Array): Overview | "incompatible" | null {
  if (!source.length || source.length > maxBundle) return null;
  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(source).replace(/\r\n/g, "\n").trim();
    if (!boundedDepth(raw)) return null;
    const root: unknown = JSON.parse(raw);
    // Native ACP export emits pretty JSON. Canonical formatting is an inexpensive
    // way to prevent silently collapsed duplicate keys and ambiguous representations.
    if (!object(root) || root.kind !== "agentbridge.acp-source" || JSON.stringify(root,null,2) !== raw) return null;
    if (root.schemaVersion !== 1) return "incompatible";
    const meta = root.manifest, files = root.files;
    const keys = Object.keys(root);
    if (keys.length !== 4 || !keys.every(key => ["kind", "schemaVersion", "manifest", "files"].includes(key))
      || !object(meta) || !object(files)) return null;
    if (meta.schemaVersion !== 1 || meta.adapter !== "acp") return "incompatible";
    if (typeof meta.id !== "string" || !/^[a-z][a-z0-9-]{0,30}(?:\.[a-z][a-z0-9-]{0,30}){1,4}$/.test(meta.id) ||
      typeof meta.version !== "string" || !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[\w.-]{1,30})?$/.test(meta.version) || meta.version.length > 44) return null;
    const manifestFields = ["schemaVersion", "id", "version", "adapter", "name", "description"];
    if (!Object.keys(meta).every(key => manifestFields.includes(key)) || typeof meta.name !== "string" || !meta.name.trim() || meta.name.length > 80
      || (meta.description !== undefined && (typeof meta.description !== "string" || meta.description.length > 500))) return null;
    const names = Object.keys(files);
    if (names.length !== expectedFiles.length || !names.every(name => (expectedFiles as readonly string[]).includes(name))) return null;
    const utf8 = new TextEncoder();
    const artifacts: ArtifactOverview[] = [];
    for (const name of expectedFiles) {
      const entry = files[name];
      if (typeof entry !== "string" || entry.length > maxSource) return null;
      const bytes = utf8.encode(entry).byteLength;
      if (bytes > maxSource) return null;
      artifacts.push({ name, bytes, missingContent: entry.trim().length === 0 });
    }
    return { id: meta.id, version: meta.version, files: artifacts };
  } catch {
    return null;
  }
}

export default function AcpBundlePeek() {
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<Overview | "invalid" | "oversize" | "incompatible" | null>(null);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const flight = useRef(false);
  return <details className="settings-local-inspection">
    <summary>预览 ACP 源码包</summary>
    <section aria-label="ACP 源码包离线预览">
      <p>选择由 AgentBridge 导出的规范格式 JSON。只显示声明的插件标识、版本与文件清单。不联网、不解包、不安装、不运行代码，也不验证发布者。</p>
      <form onSubmit={async event => {
        event.preventDefault();
        if (!file || flight.current) return;
        if (file.size > maxBundle) { setState("oversize"); return; }
        const element = event.currentTarget, ticket = ++generation.current;
        setState(null); setBusy(true); flight.current = true;
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (!element.isConnected || ticket !== generation.current) return;
          setState(previewAcpBundle(bytes) ?? "invalid");
        } catch {
          if (element.isConnected && ticket === generation.current) setState("invalid");
        } finally {
          flight.current = false;
          if (element.isConnected) setBusy(false);
        }
      }}>
        <label>选择 ACP 源码包<input type="file" accept=".json,application/json" onChange={event => {
          generation.current++; setFile(event.currentTarget.files?.[0] ?? null); setState(null);
        }}/></label>
        <button type="submit" className="btn small" disabled={!file || busy}>预览源码包</button>
      </form>
      {state === "invalid" ? <p role="status">无法预览：格式或文件清单不符合当前支持范围。</p>
        : state === "incompatible" ? <p role="status">当前仅预览 ACP v1 源码包。</p>
        : state === "oversize" ? <p role="status">文件超过 4 MiB，没有读取内容。</p>
        : state && <>
          <p role="status">仅显示包内声明，来源未验证。</p>
          <dl><dt>插件标识</dt><dd>{state.id}</dd><dt>版本</dt><dd>{state.version}</dd><dt>适配器</dt><dd>ACP v1</dd></dl>
          <ul aria-label="包内声明的文件">{state.files.map(({ name, bytes, missingContent }) => <li key={name}>{name} · {bytes} 字节{missingContent ? "（缺少内容）" : ""}</li>)}</ul>
        </>}
    </section>
  </details>;
}
