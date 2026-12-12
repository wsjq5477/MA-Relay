import { useCallback, useEffect, useRef, useState } from "react";

const maxBytes = 4 * 1024;
const fields = new Set(["schemaVersion", "kind", "id", "name", "version", "protocol", "toolMapping"]);

const protocols = ["basic-memory-v1", "agentbridge-memory-v1"] as const;
type Protocol = (typeof protocols)[number];

const protocolRoles = {
  "basic-memory-v1": "Basic Memory 专用接入",
  "agentbridge-memory-v1": "可移植适配器接入",
} satisfies Record<Protocol, string>;

const useCases = [
  ["查找（搜索和读取）", ["search", "read"]],
  ["贡献（写入）", ["write"]],
  ["移除（删除）", ["delete"]],
] as const;
type Scope = (typeof useCases)[number];
type ToolRole = Scope[1][number];
type MappingStatus =
  | "可立即审阅"
  | "缺少映射"
  | "同一工具映射到多个操作"
  | "映射与声明协议不符";
type RoleReview = { role: ToolRole; status: MappingStatus; changed: boolean };
type Preview = {
  id: string;
  name: string;
  version: string;
  protocol: Protocol;
  review: Array<{ scope: Scope; status: MappingStatus; mappings: RoleReview[] }>;
};
type State = (Preview & { selection: number; fileBytes?: ArrayBuffer })
  | "reading" | "oversize" | "invalid" | null;
type Integrity =
  | "checking" | "invalid" | "unavailable"
  | { digest: string; matches: boolean | null }
  | null;
type Baseline = Pick<Preview, "id" | "version" | "protocol"> & {
  selection: number;
  statuses: ReadonlyMap<ToolRole, MappingStatus>;
  purposeStatuses: ReadonlyMap<Scope, MappingStatus>;
  fromFile: boolean; fileDigest: string | null;
};

const preparation = {
  "basic-memory-v1": {
    fields: "本地程序、专用配置目录和项目名称",
    tools: {
      search: "bm_search",
      read: "bm_read",
      write: "bm_write",
      delete: "bm_delete",
    },
  },
  "agentbridge-memory-v1": {
    fields: "本地程序和参数列表（最多 16 项）",
    tools: {
      search: "note_search",
      read: "note_read",
      write: "note_write",
      delete: "note_delete",
    },
  },
} satisfies Record<
  Protocol,
  { fields: string; tools: Record<ToolRole, string> }
>;

function parseManifest(bytes: BufferSource): Preview | "oversize" | "invalid" {
  if (bytes.byteLength > maxBytes) return "oversize";

  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const value: unknown = JSON.parse(raw);
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return "invalid";
    }

    const keys = Object.keys(value);
    if (keys.some(key => !fields.has(key))) {
      return "invalid";
    }

    const { schemaVersion, kind, id, name, version, protocol, toolMapping } =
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

    const requiredTools = preparation[protocol].tools;
    const declared = new Map<string, string>();
    if (toolMapping !== undefined) {
      if (toolMapping === null || typeof toolMapping !== "object" || Array.isArray(toolMapping)) {
        return "invalid";
      }
      for (const [role, tool] of Object.entries(toolMapping)) {
        if (!Object.prototype.hasOwnProperty.call(requiredTools, role) || typeof tool !== "string") {
          return "invalid";
        }
        declared.set(role, tool.trim() ? tool : "");
      }
    }

    // The root and optional mapping are flat. JSON.parse would discard duplicate keys.
    let members = 0;
    for (const [token] of raw.matchAll(/"(?:[^"\\]|\\[\s\S])*"|:/g)) {
      if (token === ":") members++;
    }
    if (members !== keys.length + declared.size) return "invalid";

    const assigned = [...declared.values()];
    const review = useCases.map(scope => {
      const [, roles] = scope;
      const mappings = roles.map((role): RoleReview => {
        const tool = declared.get(role);
        const changed = tool !== requiredTools[role];
        let status: MappingStatus = "可立即审阅";
        if (!tool) status = "缺少映射";
        else if (assigned.indexOf(tool) !== assigned.lastIndexOf(tool)) {
          status = "同一工具映射到多个操作";
        } else if (changed) status = "映射与声明协议不符";
        return { role, status, changed };
      });
      const statuses = mappings.map(({ status }) => status);
      let status: MappingStatus = "可立即审阅";
      if (statuses.includes("同一工具映射到多个操作")) status = "同一工具映射到多个操作";
      else if (statuses.includes("缺少映射")) status = "缺少映射";
      else if (statuses.includes("映射与声明协议不符")) status = "映射与声明协议不符";
      return { scope, status, mappings };
    });
    return { id, name, version, protocol, review };
  } catch {
    return "invalid";
  }
}

export default function MemoryManifestPreview() {
  const inspector = useRef<HTMLDetailsElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const example = useRef<HTMLTextAreaElement>(null);
  const repair = useRef<HTMLTextAreaElement>(null);
  const repairTargets = useRef<Partial<Record<ToolRole, HTMLTableRowElement | null>>>({});
  const gapSummaryText = useRef<HTMLTextAreaElement>(null);
  const paste = useRef<HTMLTextAreaElement>(null);
  const generation = useRef(0);
  const integrityGeneration = useRef(0);
  const [state, setState] = useState<State>(null);
  const [baseline, setBaseline] = useState<Baseline | null>(null);
  const [gapsOnly, setGapsOnly] = useState(false);
  const [gapSummaryOpen, setGapSummaryOpen] = useState(false);
  const [repairView, setRepairView] = useState<"closed" | "all" | "changed">("closed");
  const repairOpen = repairView !== "closed";
  const [expected, setExpected] = useState("");
  const [integrity, setIntegrity] = useState<Integrity>(null);

  const resetIntegrity = useCallback(() => {
    integrityGeneration.current++;
    setExpected("");
    setIntegrity(null);
  }, []);

  useEffect(() => {
    const panel = inspector.current;
    if (!panel) return;
    // Attribute records retain a close even if the browser coalesces toggle events.
    const observer = new MutationObserver(records => {
      if (records.some(record => record.oldValue !== null)) {
        resetIntegrity();
        setBaseline(null);
        setGapSummaryOpen(false);
        setRepairView("closed");
      }
    });
    observer.observe(panel, { attributeFilter: ["open"], attributeOldValue: true });
    return () => observer.disconnect();
  }, [resetIntegrity]);

  const [exampleProtocol, setExampleProtocol] = useState<Protocol>(protocols[0]);
  const exampleJson = JSON.stringify({
    schemaVersion: 1,
    kind: "memory",
    id: "example-memory",
    name: "Example Memory",
    version: "1.0.0",
    protocol: exampleProtocol,
    toolMapping: preparation[exampleProtocol].tools,
  }, null, 2);
  const preview = state && typeof state === "object" ? state : null;
  const fileBytes = preview?.fileBytes;
  const fileDigest = fileBytes && integrity && typeof integrity === "object" ? integrity.digest : null;
  const byteComparison = baseline?.fromFile && fileBytes
    ? !baseline.fileDigest ? "基线尚未计算"
      : integrity === "checking" ? "正在计算"
      : fileDigest === null ? "当前尚无摘要"
      : baseline.fileDigest === fileDigest ? "一致" : "不同"
    : "不可用";
  const handoff = baseline && preview && baseline.selection !== preview.selection
    ? {
      candidate: preview,
      sameProvider: baseline.id === preview.id,
      sameProtocol: baseline.protocol === preview.protocol,
    }
    : null;
  const mappingChanges = baseline && handoff?.sameProvider && handoff.sameProtocol
    ? handoff.candidate.review.flatMap(({ mappings }) => mappings.flatMap(({ role, status: after }) => {
      const before = baseline.statuses.get(role) ?? "未知";
      return before === after ? [] : [{ role, before, after }];
    }))
    : [];
  const purposeChanges = baseline && handoff?.sameProvider && handoff.sameProtocol
    ? handoff.candidate.review.flatMap(({ scope, status: after }) => {
      const before = baseline.purposeStatuses.get(scope) ?? "未知";
      return before === after ? [] : [{ label: scope[0], before, after }];
    })
    : [];
  const requirements = preview && preparation[preview.protocol];
  const exampleRequirements = preview && preview.protocol !== exampleProtocol
    ? preparation[exampleProtocol]
    : null;
  const gapRows = preview?.review.filter(({ status }) => status !== "可立即审阅") ?? [];
  const gapSummary = gapSummaryOpen && preview
    ? preview.review.flatMap(({ mappings }) => mappings
      .filter(({ status }) => status !== "可立即审阅")
      .map(({ role, status }) => `${role}｜${status}`))
      .join("\n")
    : "";
  const repairJson = repairOpen && preview && requirements && gapRows.length > 0
    ? JSON.stringify({
      schemaVersion: 1,
      kind: "memory",
      id: preview.id,
      name: preview.name,
      version: preview.version,
      protocol: preview.protocol,
      toolMapping: requirements.tools,
    }, null, 2)
    : null;
  const repairRows = repairOpen && preview
    ? preview.review.flatMap(({ mappings }) => mappings)
    : [];
  const visibleRepairRows = repairView === "changed" ? repairRows.filter(row => row.changed) : repairRows;
  const visibleRows = gapsOnly ? gapRows : (preview?.review ?? []);
  const mappingStatus = gapRows.length === 0
    ? "工具映射可立即审阅。"
    : "工具映射审阅受阻。";
  const status = state === "reading" ? "正在读取本地清单。"
    : state === "oversize" ? "清单超过 4 KiB。"
    : state === "invalid" ? "无法预览：清单不符合支持的格式。"
    : preview ? `${mappingStatus} 本次仅审阅本地清单声明。实际安装状态未知，工具可用性未检测，操作权限未验证。`
    : "";

  return (
    <details ref={inspector} className="settings-local-inspection" style={{ minWidth: 0 }}>
      <summary>预览记忆提供方清单</summary>
      <section aria-label="记忆提供方清单离线预览" style={{ overflowWrap: "anywhere" }}>
        <p>在本地离线查看清单声明的标识、版本、协议和工具映射状态。</p>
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
              rows={14}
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
        <label>
          粘贴清单 JSON
          <textarea
            ref={paste}
            autoComplete="off"
            spellCheck={false}
            rows={5}
            style={{ display: "block", width: "100%", boxSizing: "border-box" }}
          />
        </label>
        <button type="button" className="btn small" onClick={() => {
          const input = paste.current;
          if (!input) return;
          const raw = input.value;
          input.value = "";

          const ticket = ++generation.current;
          resetIntegrity();
          const next = raw.length > maxBytes
            ? "oversize"
            : parseManifest(new TextEncoder().encode(raw));
          setGapsOnly(false);
          setGapSummaryOpen(false);
          setRepairView("closed");
          setState(typeof next === "object" ? { ...next, selection: ticket } : next);
        }}>
          预览粘贴内容
        </button>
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
            resetIntegrity();
            setGapsOnly(false);
            setGapSummaryOpen(false);
            setRepairView("closed");
            if (file.size > maxBytes) {
              setState("oversize");
              return;
            }

            setState("reading");
            let next: State;
            try {
              const fileBytes = await file.arrayBuffer();
              const parsed = parseManifest(fileBytes);
              next = typeof parsed === "object" ? { ...parsed, selection: ticket, fileBytes } : parsed;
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
        {preview && requirements && <details key={preview.selection}>
          <summary>对照接入准备与最少工具</summary>
          <section aria-label="提供方接入前准备">
            <p>所声明的协议要求本地 MCP stdio。</p>
            <p>清单需准备：{requirements.fields}。</p>
            {exampleRequirements && <p>示例需准备：{exampleRequirements.fields}。</p>}
            {gapRows.length > 0 && (
              <label>
                <input
                  type="checkbox"
                  checked={gapsOnly}
                  onChange={event => setGapsOnly(event.currentTarget.checked)}
                />
                仅显示映射问题
              </label>
            )}
            <p aria-live="polite">
              共 {preview.review.length} 行，显示 {visibleRows.length} 行。
            </p>
            <table
              aria-label={exampleRequirements
                ? `协议要求的最少工具，清单：${protocolRoles[preview.protocol]}，示例：${protocolRoles[exampleProtocol]}`
                : `协议要求的最少工具，清单：${protocolRoles[preview.protocol]}`}
            >
              <thead>
                <tr><th scope="col">用途</th><th scope="col">协议要求的最少工具</th><th scope="col">清单工具映射</th></tr>
              </thead>
              <tbody>
                {visibleRows.map(({ scope: [label, roles], status }) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>
                      <div>{exampleRequirements && "清单："}{roles.map(role => requirements.tools[role]).join("、")}</div>
                      {exampleRequirements && (
                        <div>示例：{roles.map(role => exampleRequirements.tools[role]).join("、")}</div>
                      )}
                    </td>
                    <td>{status}</td>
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
        {preview && (
          <button type="button" className="btn small" onClick={() => {
            const { id, version, protocol, selection, review } = preview;
            const statuses = new Map(review.flatMap(({ mappings }) =>
              mappings.map(({ role, status }) => [role, status] as const)));
            const purposeStatuses = new Map(review.map(({ scope, status }) => [scope, status] as const));
            setBaseline({
              id, version, protocol, selection, statuses, purposeStatuses,
              fromFile: Boolean(fileBytes), fileDigest,
            });
          }}>
            将当前清单设为基线
          </button>
        )}
        {baseline && (
          <>
            <p>已固定基线版本 {baseline.version}。{!handoff && "请预览候选清单。"}</p>
            <button type="button" className="btn small" onClick={() => setBaseline(null)}>
              清除基线
            </button>
          </>
        )}
        {handoff && (
          <details key={handoff.candidate.selection}>
            <summary>查看版本交接对照</summary>
            <section aria-label="版本交接对照">
              <p>候选版本 {handoff.candidate.version}。</p>
              <p>提供方标识{handoff.sameProvider ? "完全一致" : "不同"}。</p>
              <p>声明协议{handoff.sameProtocol ? "一致" : "不同"}。</p>
              {handoff.sameProvider && handoff.sameProtocol ? (
                <>
                  {purposeChanges.length > 0 ? (
                    <ul aria-label="用途状态变化">
                      {purposeChanges.map(({ label, before, after }) => (
                        <li key={label}>{label}：{before} → {after}</li>
                      ))}
                    </ul>
                  ) : <p>用途审阅状态没有变化。</p>}
                  {mappingChanges.length > 0 ? (
                    <ul aria-label="逐项映射状态变化">
                      {mappingChanges.map(({ role, before, after }) => (
                        <li key={role}>{role}：基线 {before} → 候选 {after}</li>
                      ))}
                    </ul>
                  ) : <p>逐项映射状态没有变化。</p>}
                </>
              ) : <p>无法比较逐项映射状态。提供方标识和声明协议需一致。</p>}
              <p role="status">原始文件字节：{byteComparison}。</p>
              <p>实际兼容性、安装状态、工具可用性和操作权限均未知。</p>
            </section>
          </details>
        )}
        {preview && requirements && gapRows.length > 0 && (
          <>
            <button
              type="button"
              className="btn small"
              aria-expanded={gapSummaryOpen}
              onClick={() => setGapSummaryOpen(open => !open)}
            >
              {gapSummaryOpen ? "收起映射问题摘要" : "查看映射问题摘要"}
            </button>
            {gapSummaryOpen && (
              <section aria-label="映射问题摘要">
                <textarea
                  ref={gapSummaryText}
                  aria-label="映射问题摘要文本"
                  readOnly
                  spellCheck={false}
                  rows={4}
                  value={gapSummary}
                  style={{ display: "block", width: "100%", boxSizing: "border-box" }}
                />
                <button type="button" className="btn small" onClick={() => {
                  gapSummaryText.current?.focus();
                  gapSummaryText.current?.select();
                }}>
                  选中映射问题摘要
                </button>
              </section>
            )}
            <button
              type="button"
              className="btn small"
              aria-expanded={repairOpen}
              onClick={() => setRepairView(repairOpen ? "closed" : "all")}
            >
              {repairOpen ? "收起建议修正" : "查看建议修正"}
            </button>
            {repairJson !== null && (
              <section aria-label="建议修正">
                <p>按清单声明的协议生成本地草稿。不会改写原文件，也不会运行或检测工具。</p>
                {repairRows.some(row => !row.changed) && (
                  <label>
                    <input
                      type="checkbox"
                      checked={repairView === "changed"}
                      onChange={event => setRepairView(event.currentTarget.checked ? "changed" : "all")}
                    />
                    仅显示需改动的映射
                  </label>
                )}
                <p aria-live="polite">
                  共 {repairRows.length} 项，显示 {visibleRepairRows.length} 项。
                </p>
                <div role="group" aria-label="定位映射角色" style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                  {visibleRepairRows.map(({ role }) => (
                    <button
                      key={role}
                      type="button"
                      className="btn small"
                      onClick={() => repairTargets.current[role]?.focus()}
                    >
                      定位 {role}
                    </button>
                  ))}
                </div>
                <table aria-label="逐项映射对照">
                  <thead>
                    <tr>
                      <th scope="col">角色</th>
                      <th scope="col">修正前</th>
                      <th scope="col">修正后</th>
                      <th scope="col">是否改动</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRepairRows.map(({ role, status, changed }) => (
                      <tr
                        key={role}
                        tabIndex={-1}
                        ref={row => { repairTargets.current[role] = row; }}
                      >
                        <th scope="row">{role}</th>
                        <td>{status}</td>
                        <td>{requirements.tools[role]}</td>
                        <td>{changed ? "是" : "否"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <textarea
                  ref={repair}
                  aria-label="修正后 JSON"
                  readOnly
                  spellCheck={false}
                  rows={14}
                  value={repairJson}
                  style={{ display: "block", width: "100%", boxSizing: "border-box" }}
                />
                <button type="button" className="btn small" onClick={() => {
                  repair.current?.focus();
                  repair.current?.select();
                }}>
                  选中修正后 JSON
                </button>
              </section>
            )}
          </>
        )}
        {fileBytes && (
          <section aria-label="核对原始文件 SHA-256">
            <p>此处核对原始文件字节。工具映射、文件签名和启用状态需分别验证。</p>
            <label>
              预期 SHA-256（可选，64 位十六进制）
              <input
                type="text"
                value={expected}
                maxLength={65}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                onChange={event => {
                  integrityGeneration.current++;
                  setExpected(event.currentTarget.value);
                  setIntegrity(null);
                }}
              />
            </label>
            <button type="button" className="btn small" disabled={integrity === "checking"} onClick={async () => {
              const panel = inspector.current;
              if (!panel?.open) return;
              const ticket = ++integrityGeneration.current;
              if (expected && (expected.length !== 64 || /[^0-9a-f]/i.test(expected))) {
                setIntegrity("invalid");
                return;
              }
              setIntegrity("checking");
              let result: Integrity;
              try {
                const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", fileBytes));
                const digest = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
                result = { digest, matches: expected ? digest === expected.toLowerCase() : null };
              } catch {
                result = "unavailable";
              }
              if (inspector.current === panel && panel.open && ticket === integrityGeneration.current) {
                setIntegrity(result);
              }
            }}>
              计算文件 SHA-256
            </button>
            <div role="status">
              {integrity === "checking" && <p>正在计算 SHA-256。</p>}
              {integrity === "invalid" && <p>请输入 64 位十六进制 SHA-256。</p>}
              {integrity === "unavailable" && <p>无法计算文件 SHA-256。</p>}
              {integrity && typeof integrity === "object" && (
                <>
                  <p>文件 SHA-256：<code>{integrity.digest}</code></p>
                  {integrity.matches !== null && (
                    <p>{integrity.matches ? "SHA-256 完全匹配。" : "SHA-256 不匹配。"}</p>
                  )}
                </>
              )}
            </div>
          </section>
        )}
      </section>
    </details>
  );
}
