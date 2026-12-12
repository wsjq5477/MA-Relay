import { useRef, useState } from "react";

const expectedFiles = ["adapter.cjs", "launch.example.json", "README.md", "smoke.cjs"] as const;
const maxBundle = 4 * 1024 * 1024;
const maxSource = 128 * 1024;
type ArtifactOverview = { name: (typeof expectedFiles)[number]; bytes: number; missingContent: boolean };
const reviewSteps: Record<ArtifactOverview["name"], string> = {
  "adapter.cjs": "核对适配器会启动什么程序、访问哪些资源。",
  "launch.example.json": "核对启动命令、参数和环境变量，确认示例里没有真实凭据。",
  "README.md": "核对依赖和使用说明是否适合你的环境。",
  "smoke.cjs": "核对自检脚本会检查什么，以及是否会修改文件。",
};
type Overview = { id: string; version: string; files: readonly ArtifactOverview[] };
type ParsedBundle = {
  overview: Overview;
  contents: readonly Uint8Array[];
};
type DigestBundle = { overview: Overview; digests: readonly string[] | null; fileDigest: string | null };
const compatibilityStatus = {
  "bundle-schema": "源码包格式版本不受支持。请向提供方索取 schemaVersion 为 1 的 ACP 源码包。",
  "manifest-schema": "清单格式版本不受支持。请向提供方索取 manifest.schemaVersion 为 1 的 ACP 源码包。",
  adapter: "清单声明的适配器类型不受支持。请向提供方索取 ACP 源码包。",
};
type CompatibilityIssue = keyof typeof compatibilityStatus;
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

function parseAcpBundle(source: Uint8Array): ParsedBundle | CompatibilityIssue | null {
  if (!source.length || source.length > maxBundle) return null;
  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(source).replace(/\r\n/g, "\n").trim();
    if (!boundedDepth(raw)) return null;
    const root: unknown = JSON.parse(raw);
    // Native ACP export emits pretty JSON. Canonical formatting is an inexpensive
    // way to prevent silently collapsed duplicate keys and ambiguous representations.
    if (!object(root) || root.kind !== "agentbridge.acp-source" || JSON.stringify(root,null,2) !== raw) return null;
    if (root.schemaVersion !== 1) return "bundle-schema";
    const meta = root.manifest, files = root.files;
    const keys = Object.keys(root);
    if (keys.length !== 4 || !keys.every(key => ["kind", "schemaVersion", "manifest", "files"].includes(key))
      || !object(meta) || !object(files)) return null;
    if (meta.schemaVersion !== 1) return "manifest-schema";
    if (meta.adapter !== "acp") return "adapter";
    if (typeof meta.id !== "string" || !/^[a-z][a-z0-9-]{0,30}(?:\.[a-z][a-z0-9-]{0,30}){1,4}$/.test(meta.id) ||
      typeof meta.version !== "string" || !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[\w.-]{1,30})?$/.test(meta.version) || meta.version.length > 44) return null;
    const manifestFields = ["schemaVersion", "id", "version", "adapter", "name", "description"];
    if (!Object.keys(meta).every(key => manifestFields.includes(key)) || typeof meta.name !== "string" || !meta.name.trim() || meta.name.length > 80
      || (meta.description !== undefined && (typeof meta.description !== "string" || meta.description.length > 500))) return null;
    const names = Object.keys(files);
    if (names.length !== expectedFiles.length || !names.every(name => (expectedFiles as readonly string[]).includes(name))) return null;
    const utf8 = new TextEncoder();
    const artifacts: ArtifactOverview[] = [];
    const contents: Uint8Array[] = [];
    for (const name of expectedFiles) {
      const entry = files[name];
      if (typeof entry !== "string" || entry.length > maxSource) return null;
      const bytes = utf8.encode(entry).byteLength;
      if (bytes > maxSource) return null;
      artifacts.push({ name, bytes, missingContent: entry.trim().length === 0 });
      contents.push(utf8.encode(JSON.stringify(entry)));
    }
    return { overview: { id: meta.id, version: meta.version, files: artifacts }, contents };
  } catch {
    return null;
  }
}

export function previewAcpBundle(source: Uint8Array): Overview | "incompatible" | null {
  const bundle = parseAcpBundle(source);
  return typeof bundle === "string" ? "incompatible" : bundle?.overview ?? null;
}

type SlotState = { overview: Overview; fileDigest: string | null }
  | "invalid" | "oversize" | CompatibilityIssue | null;

async function sha256(bytes: BufferSource): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

function BundleFileFingerprint({ digest }: { digest: string }) {
  const [revealed, setRevealed] = useState(false);
  return <>
    <button type="button" className="btn small" aria-expanded={revealed}
      onClick={() => setRevealed(value => !value)}>
      {revealed ? "隐藏文件 SHA-256" : "显示文件 SHA-256"}
    </button>
    {revealed && <>
      <p>按所选文件的原始字节计算，仅用于核对交付文件。包内文件按内容比较。来源与数字签名须另行核验。</p>
      <textarea aria-label="文件 SHA-256" readOnly rows={2} value={digest}
        style={{ boxSizing: "border-box", width: "100%", overflowWrap: "anywhere" }}
        onFocus={event => event.currentTarget.select()} />
    </>}
  </>;
}

function BundlePicker({ label, action, clearLabel, hideOverview, onResult }: {
  label: string;
  action: string;
  clearLabel: string;
  hideOverview: boolean;
  onResult: (bundle: DigestBundle | null) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<SlotState>(null);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const generation = useRef(0);

  function select(next: File | null) {
    generation.current++;
    setFile(next);
    setState(null);
    setBusy(false);
    onResult(null);
  }

  return <div role="group" aria-label={label}>
    <form onSubmit={async event => {
      event.preventDefault();
      if (!file || busy) return;
      const form = event.currentTarget;
      const ticket = ++generation.current;
      const isCurrent = () => form.isConnected && generation.current === ticket;
      setState(null);
      onResult(null);
      if (file.size > maxBundle) {
        setState("oversize");
        return;
      }

      setBusy(true);
      try {
        const source = await file.arrayBuffer();
        if (!isCurrent()) return;
        const bundle = parseAcpBundle(new Uint8Array(source));
        if (!bundle || typeof bundle === "string") {
          setState(bundle ?? "invalid");
          return;
        }
        const [digests, fileDigest] = await Promise.all([
          Promise.all(bundle.contents.map(entry => sha256(new Uint8Array(entry)))).catch(() => null),
          sha256(source).catch(() => null),
        ]);
        if (!isCurrent()) return;
        setState({ overview: bundle.overview, fileDigest });
        onResult({ overview: bundle.overview, digests, fileDigest });
      } catch {
        if (isCurrent()) setState("invalid");
      } finally {
        if (isCurrent()) setBusy(false);
      }
    }}>
      <input hidden ref={picker} aria-label={label} type="file"
        accept=".json,application/json"
        onChange={event => select(event.currentTarget.files?.[0] ?? null)} />
      <button type="button" className="btn small" onClick={() => picker.current?.click()}>
        {label}
      </button>
      <button type="submit" className="btn small" disabled={!file || busy}>
        {action}
      </button>
      {file && <button type="button" className="btn small" onClick={() => {
        if (picker.current) picker.current.value = "";
        select(null);
      }}>{clearLabel}</button>}
    </form>
    {busy ? <p role="status">正在读取源码包。</p>
      : state === "invalid" ? <p role="status">无法预览：格式或文件清单不符合当前支持范围。</p>
      : state === "oversize" ? <p role="status">文件超过 4 MiB，没有读取内容。</p>
      : typeof state === "string" ? <p role="status">{compatibilityStatus[state]}</p>
      : state ? !hideOverview && <>
        <p role="status">仅显示包内声明，来源未验证。</p>
        <dl><dt>插件标识</dt><dd>{state.overview.id}</dd><dt>版本</dt><dd>{state.overview.version}</dd><dt>适配器</dt><dd>ACP v1</dd></dl>
        <ul aria-label="源码包核对清单">
          {state.overview.files.map(({ name, bytes, missingContent }) =>
            <li key={name}>
              {name} · {bytes} 字节{missingContent ? "（缺少内容）" : ""}
              {" · "}{missingContent ? "请向提供方索取完整文件。" : reviewSteps[name]}
            </li>)}
        </ul>
        {state.fileDigest && <BundleFileFingerprint digest={state.fileDigest} />}
      </> : file && <p role="status">已选择源码包。</p>}
  </div>;
}

type FileComparison = "unavailable" | {
  versionChange: { before: string; after: string } | null;
  changed: readonly { before: ArtifactOverview; after: ArtifactOverview }[];
};
type Comparison = "different-id" | { rawMatch: boolean | null; versionMatch: boolean; files: FileComparison } | null;

function comparisonSummary(comparison: "different-id" | FileComparison, differencesOnly: boolean): string {
  if (comparison === "different-id") return "插件标识不同，无法比较文件内容。";
  if (comparison === "unavailable") return "当前环境无法计算内容摘要，仍可查看两份包的声明。";

  const { versionChange, changed } = comparison;
  const files = changed.length
    ? `文件内容有差异：${changed.map(({ before }) => before.name).join("、")}。`
    : "";
  if (differencesOnly) {
    const version = versionChange ? `声明版本 ${versionChange.before} → ${versionChange.after}。` : "";
    return (version + files) || "所比较的声明版本和四个文件内容一致。";
  }
  return `${versionChange ? "声明版本不同。" : "声明版本相同。"}${files || "四个声明文件的内容一致。"}`;
}

export default function AcpBundlePeek() {
  const packages = useRef<[DigestBundle | null, DigestBundle | null]>([null, null]);
  const [packageComparison, setComparison] = useState<Comparison>(null);
  const [differencesOnly, setDifferencesOnly] = useState(false);
  const [copyStatus, setCopyStatus] = useState<"copying" | "copied" | "failed" | null>(null);
  const copyGeneration = useRef(0);

  function updatePackage(slot: 0 | 1, bundle: DigestBundle | null) {
    copyGeneration.current++;
    setCopyStatus(null);
    packages.current[slot] = bundle;
    const [first, second] = packages.current;
    if (!first || !second) {
      setComparison(null);
      return;
    }
    if (first.overview.id !== second.overview.id) {
      setComparison("different-id");
      return;
    }

    const rawMatch = first.fileDigest === null || second.fileDigest === null
      ? null : first.fileDigest === second.fileDigest;
    const beforeVersion = first.overview.version, afterVersion = second.overview.version;
    const versionMatch = beforeVersion === afterVersion;
    const before = first.digests, after = second.digests;
    if (!before || !after) { setComparison({ rawMatch, versionMatch, files: "unavailable" }); return; }
    const changed = first.overview.files.flatMap((file, index) =>
      before[index] === after[index] ? [] : [{ before: file, after: second.overview.files[index]! }],
    );
    const versionChange = versionMatch ? null : { before: beforeVersion, after: afterVersion };
    setComparison({ rawMatch, versionMatch, files: { versionChange, changed } });
  }

  const comparison = typeof packageComparison === "object" ? packageComparison?.files ?? null : packageComparison;

  async function copyComparison(button: HTMLButtonElement) {
    if (!packageComparison || packageComparison === "different-id" || copyStatus === "copying") return;
    const generation = ++copyGeneration.current;
    const { rawMatch, versionMatch, files } = packageComparison;
    const fileStatuses = expectedFiles.map(name => {
      if (files === "unavailable") return `${name} unknown`;
      const differs = files.changed.some(({ before }) => before.name === name);
      return `${name} ${differs ? "differ" : "match"}`;
    });
    const text = [
      `package-bytes ${rawMatch === null ? "unknown" : rawMatch ? "match" : "differ"}`,
      `declared-version ${versionMatch ? "match" : "differ"}`,
      ...fileStatuses,
      "仅比较所选包的原始字节、声明版本和文件内容，不验证来源或安装。",
    ].join("\n");

    setCopyStatus("copying");
    let result: "copied" | "failed";
    try {
      await navigator.clipboard.writeText(text);
      result = "copied";
    } catch {
      result = "failed";
    }
    if (button.isConnected && generation === copyGeneration.current) setCopyStatus(result);
  }

  const canFilter = comparison !== null && typeof comparison === "object";
  const showDifferences = canFilter && differencesOnly;

  return <details className="settings-local-inspection">
    <summary>预览 ACP 源码包</summary>
    <section aria-label="ACP 源码包离线预览">
      <p>选择由 AgentBridge 导出的规范格式 JSON。可选第二个包，比较同一插件的四个声明文件。不联网、不安装、不运行代码，也不验证发布者。</p>
      <BundlePicker label="选择 ACP 源码包" action="预览源码包" clearLabel="清空源码包"
        hideOverview={showDifferences} onResult={bundle => updatePackage(0, bundle)} />
      <BundlePicker label="选择对比 ACP 源码包" action="预览对比包" clearLabel="清空对比包"
        hideOverview={showDifferences} onResult={bundle => updatePackage(1, bundle)} />
      {canFilter && <label>
        <input type="checkbox" checked={differencesOnly}
          onChange={event => setDifferencesOnly(event.currentTarget.checked)} />
        仅显示差异
      </label>}
      {comparison && <>
        <p role="status" aria-label="文件内容比较">
          {comparisonSummary(comparison, showDifferences)}
        </p>
        {packageComparison && typeof packageComparison === "object" && <details>
          <summary>核对交付包</summary>
          <ul aria-label="交付包核对结果">
            <li>{packageComparison.rawMatch === null ? "所选包原始字节 SHA-256 比较未知"
              : packageComparison.rawMatch ? "所选包原始字节 SHA-256 一致" : "所选包原始字节 SHA-256 不同"}</li>
            <li>{packageComparison.files === "unavailable" ? "声明文件 SHA-256 比较未知"
              : packageComparison.files.changed.length ? "声明文件 SHA-256 有差异"
              : packageComparison.files.versionChange ? "声明文件 SHA-256 一致，声明版本不同"
              : "声明文件 SHA-256 一致，声明版本相同"}</li>
          </ul>
        </details>}
        {typeof comparison === "object" && comparison.changed.length > 0 &&
          <ul aria-label="变更文件核对">
            {comparison.changed.map(({ before, after }) =>
              <li key={before.name}>
                {before.name} · 原包 {before.bytes} 字节{before.missingContent ? "（缺少内容）" : ""}
                {" → 对比包 "}{after.bytes} 字节{after.missingContent ? "（缺少内容）" : ""}
              </li>)}
          </ul>}
        {comparison !== "different-id" && <>
          <button type="button" className="btn small" disabled={copyStatus === "copying"} onClick={event => void copyComparison(event.currentTarget)}>
            复制文件比较摘要
          </button>
          <span role="status">
            {copyStatus === "copied" ? "已复制摘要。" : copyStatus === "failed" ? "无法写入剪贴板。" : ""}
          </span>
        </>}
      </>}
    </section>
  </details>;
}
