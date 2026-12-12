import WorkflowDraftBuilder, { type DraftResult } from "./WorkflowDraftBuilder";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  previewWorkflowRecipe,
  alignWorkflowRecipeScenarioInputs,
  compareWorkflowRecipeChoices,
  compareWorkflowRecipeDataflow,
  compareWorkflowRecipeReferences,
  compareWorkflowRecipeRoles,
  compareWorkflowRecipeScenarioRequirements,
  deriveRehearsalEvidence,
  deriveReceiverConditionConflicts,
  deriveReceiverRequirements,
  rehearsalStatus,
  sortedPositions,
  workflowRecipeStarterJson,
  WorkflowRecipeValidationError,
  type WorkflowRecipeInvalidReason,
  type WorkflowRecipeScenarioRequirement,
} from "./workflow-recipe-preview";

const maxRecipeBytes = 64 * 1024;
const outputNames = { text: "文本", commit: "Git 提交", artifact: "产物与 SHA-256", "artifact-check": "核对前序产物" } as const;
const bindingNames = { invoker: "调用方", team: "小队" } as const;
const sides = ["旧版", "新版"] as const;
type Side = (typeof sides)[number];
type Preview = ReturnType<typeof previewWorkflowRecipe>;
type StarterKind = keyof typeof outputNames;
const starterKinds = Object.keys(outputNames) as StarterKind[];
type InvalidPane = WorkflowRecipeInvalidReason | "invalid";
type Pane = Preview | InvalidPane | "reading" | "oversize" | null;
type Step = Preview["stepShapes"][number];

function ChoiceComparison({ before, after }: { before: Preview; after: Preview }) {
  const [comparison, setComparison] = useState<Awaited<ReturnType<typeof compareWorkflowRecipeChoices>>>();
  useEffect(() => {
    let active = true;
    void compareWorkflowRecipeChoices(before, after).then(result => {
      if (active) setComparison(result);
    });
    return () => { active = false; };
  }, [before, after]);

  const changes = comparison?.kind === "compared" ? comparison.changes : [];
  const displayInput = (input: (typeof changes)[number]["before"]) => input
    ? `输入 ${input.ordinal}（${input.count ? `${input.count} 项` : "自由文本"}）`
    : "未声明";

  return <>
    <p role="status" aria-label="选项列表比较">{comparison === undefined
      ? "正在比较选项列表。"
      : comparison.kind === "unavailable" ? "无法比较选项列表。"
      : comparison.kind === "different-definition" ? "工作流定义标识不同，无法比较选项列表。"
      : changes.length ? `${changes.length} 个输入的选项列表有差异。` : "选项列表一致。"}</p>
    {changes.length > 0 && <ul aria-label="选项列表差异">
      {changes.map(({ before, after }) => <li key={before ? `old-${before.ordinal}` : `new-${after?.ordinal}`}>
        {`${!before?.count ? "新增选项列表" : !after?.count ? "移除选项列表" : "选项列表有变化"} · ${displayInput(before)} → ${displayInput(after)}`}
      </li>)}
    </ul>}
  </>;
}

function RoleComparison({ before, after }: { before: Preview; after: Preview }) {
  const comparison = compareWorkflowRecipeRoles(before, after);
  const changes = comparison.kind === "compared" ? comparison.changes : [];
  return <>
    <p role="status" aria-label="步骤角色比较">{comparison.kind === "different-definition"
      ? "工作流定义标识不同，无法比较步骤角色。"
      : comparison.kind === "unavailable" ? "无法比较步骤角色。"
      : changes.length ? `${changes.length} 个步骤的角色有差异。` : "未发现匹配步骤的角色差异。"}</p>
    {changes.length > 0 && <ul aria-label="步骤角色差异">
      {changes.map(({ kind, before, after }) => <li key={before.position}>
        {`旧版第 ${before.position} 步 → 新版第 ${after.position} 步 · ` +
          `${kind === "assignment" ? "角色改派" : "同一角色的绑定变化"} · ` +
          `旧版角色 ${before.rolePosition}（${bindingNames[before.binding]}） → 新版角色 ${after.rolePosition}（${bindingNames[after.binding]}）`}
      </li>)}
    </ul>}
  </>;
}

const errorLabels = {
  malformed: "JSON 格式或定义结构无效。",
  unsupported: "工作流版本或定义用法不受支持。",
  "unknown-dependency": "工作流引用的依赖不可用。",
  invalid: "无法读取或预览。",
} satisfies Record<InvalidPane, string>;

const labels = {
  binding: "角色绑定",
  output: "产物类型",
  review: "事前审查",
  condition: "条件",
  exclusive: "独占输入",
} satisfies Record<keyof Step, string>;
const fields = Object.keys(labels) as (keyof Step)[];

const edgeNames = {
  artifactSource: "产物引用",
  checkedArtifact: "核对结果引用",
} satisfies Record<Preview["dataflowEdges"][number]["role"], string>;

function ReferenceComparison({ before, after }: { before: Preview; after: Preview }) {
  if (!before.dataflowEdges.length && !after.dataflowEdges.length) return null;
  const comparison = compareWorkflowRecipeReferences(before, after);
  const changes = comparison.kind === "compared" ? comparison.changes : [];
  const kinds = {
    added: "新增引用", removed: "移除引用",
    changed: "来源步骤标识不同", moved: "两端步骤标识未变，位置有变",
  };
  const route = (side: Side, edge: Preview["dataflowEdges"][number] | undefined) =>
    edge && `${side}第 ${edge.from} 步 → 第 ${edge.to} 步`;
  return <>
    <p role="status" aria-label="产物交接比较">{comparison.kind === "different-definition"
      ? "工作流定义标识不同，无法比较产物交接。"
      : comparison.kind === "unavailable" ? "无法比较产物交接。"
      : changes.length ? `按接收步骤标识和引用类型匹配，${changes.length} 处产物交接的标识或位置有差异。`
      : "产物交接的步骤标识和位置一致。"}</p>
    {changes.length > 0 && <ul aria-label="产物交接差异" style={{ overflowWrap: "anywhere" }}>
      {changes.map(({ kind, role, before, after }) => <li key={`${role}-${before?.to}-${after?.to}`}>
        {[edgeNames[role], kinds[kind], route("旧版", before), route("新版", after)].filter(Boolean).join(" · ")}
      </li>)}
    </ul>}
  </>;
}

function display(value: Step[keyof Step]) {
  if (typeof value === "boolean") return value ? "有" : "无";
  if (value === undefined) return "未声明";
  if (value === "invoker" || value === "team") return bindingNames[value];
  return outputNames[value];
}

function displaySource(position: number | undefined) {
  return position === undefined ? "未声明" : `第 ${position} 步`;
}

function displayCondition(condition: NonNullable<Preview["stepConditions"][number]>) {
  return `输入 ${condition.input} 的选项 ${condition.option}`;
}

function compare(before: Preview, after: Preview) {
  const dataflowChanges = compareWorkflowRecipeDataflow(before, after);
  return Array.from({ length: Math.max(before.stepCount, after.stepCount) })
    .flatMap((_, index) => {
      const oldStep = before.stepShapes[index];
      const newStep = after.stepShapes[index];
      const position = `第 ${index + 1} 步`;
      if (!oldStep) return [`${position} 新增位置`];
      if (!newStep) return [`${position} 移除位置`];
      const changes = fields
        .filter(field => oldStep[field] !== newStep[field])
        .map(field => `${labels[field]}（${display(oldStep[field])} → ${display(newStep[field])}）`);
      const oldCondition = before.stepConditions[index];
      const newCondition = after.stepConditions[index];
      if (
        oldCondition && newCondition &&
        (oldCondition.input !== newCondition.input || oldCondition.option !== newCondition.option)
      ) {
        changes.push(`条件引用（${displayCondition(oldCondition)} → ${displayCondition(newCondition)}）`);
      }
      for (const { role, oldSource, newSource } of dataflowChanges[index] ?? []) {
        changes.push(edgeNames[role]+"（"+displaySource(oldSource)+" → "+displaySource(newSource)+"）");
      }
      return changes.length ? [`${position} ${changes.join("、")}`] : [];
    });
}

function compatibilityLines(side: Side, preview: Preview) {
  const steps = preview.stepShapes;
  const choiceInputs = preview.inputChoiceCounts.filter(count => count > 0);
  const outputs = starterKinds.flatMap(kind => {
    const count = steps.filter(step => step.output === kind).length;
    return count ? [`${outputNames[kind]} ${count}`] : [];
  });
  const artifactSources = preview.dataflowEdges.filter(edge => edge.role === "artifactSource").length;
  const checkedArtifacts = preview.dataflowEdges.filter(edge => edge.role === "checkedArtifact").length;
  return [
    side,
    `步骤 ${preview.stepCount} · 条件 ${steps.filter(step => step.condition).length} · 事前审查 ${steps.filter(step => step.review).length} · 独占输入 ${steps.filter(step => step.exclusive).length}`,
    `角色声明 · 调用方 ${preview.roleBindings.filter(binding => binding === "invoker").length} · 小队 ${preview.roleBindings.filter(binding => binding === "team").length}`,
    `输入声明 · 自由文本 ${preview.inputChoiceCounts.length - choiceInputs.length} · 选择 ${choiceInputs.length}（共 ${choiceInputs.reduce((total, count) => total + count, 0)} 项）`,
    `产物声明 · ${outputs.join(" · ") || "未声明"}`,
    `产物交接 · 产物引用 ${artifactSources} · 核对结果引用 ${checkedArtifacts} · 声明产物根目录 ${preview.artifactRootCount}`,
  ];
}

function CompatibilitySummary({ old, next }: { old: Preview | null; next: Preview | null }) {
  const [copyStatus, setCopyStatus] = useState("");
  const text = [
    "工作流兼容性摘要",
    "仅统计定义声明。实际角色、产物目录和可运行性未核验。",
    ...(old ? ["", ...compatibilityLines("旧版", old)] : []),
    ...(next ? ["", ...compatibilityLines("新版", next)] : []),
  ].join("\n");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("已复制摘要。");
    } catch {
      setCopyStatus("无法写入剪贴板。可在文本框内手动复制。");
    }
  }

  return <>
    <label>摘要（只读）<textarea rows={5} readOnly spellCheck={false}
      style={{ display: "block", inlineSize: "100%", boxSizing: "border-box" }} value={text} />
    </label>
    <button className="btn small" type="button" onClick={copy}>复制摘要</button>
    <div aria-live="polite">{copyStatus}</div>
  </>;
}

function ReproducibilityRequirements({ side, preview }: { side: Side; preview: Preview }) {
  const inputs = preview.inputChoiceCounts.map((count, index) =>
    `输入 ${index + 1}（${count ? `${count} 项选择` : "自由文本"}）`,
  );
  const artifactSources = preview.dataflowEdges.filter(({ role }) => role === "artifactSource").length;
  const checkedArtifacts = preview.dataflowEdges.filter(({ role }) => role === "checkedArtifact").length;
  const conditions = preview.stepConditions.flatMap((condition, index) => condition === null ? [] : [
    `第 ${index + 1} 步在输入 ${condition.input} 选择选项 ${condition.option} 时符合条件`,
  ]);

  return <section aria-label={`${side}复现要求`}>
    <h3>复现要求</h3>
    <ul>
      <li>输入 · {inputs.join("、") || "未声明"}</li>
      <li>产物交接 · {preview.dataflowEdges.length
        ? `${edgeNames.artifactSource} ${artifactSources} 处、${edgeNames.checkedArtifact} ${checkedArtifacts} 处`
        : "未声明"}</li>
      <li>分支条件 · {conditions.join("、") || "未声明"}</li>
      {preview.stepExclusiveInputs.map((input, index) => input === null ? null :
        <li key={index}>
          {`独占输入 · 第 ${index + 1} 步引用输入 ${input}${preview.stepConditions[index] ? "（有条件）" : ""}`}
        </li>,
      )}
    </ul>
  </section>;
}

function RoleBindingChecklist({ side, preview }: { side: Side; preview: Preview }) {
  const used = preview.roleUsage.filter(role => role.unconditionalSteps + role.conditionalSteps > 0);
  const unused = preview.roleUsage.filter(role => role.unconditionalSteps + role.conditionalSteps === 0);
  return <details>
    <summary>核对工作流角色</summary>
    <section aria-label={side+"角色绑定清单"}>
      <p>按声明顺序编号。实际身份、部署和可运行性未核验。</p>
      <ul aria-label="步骤引用的角色">{used.map(role => <li key={role.position}>
        角色 {role.position} · {bindingNames[role.binding]} · 无条件 {role.unconditionalSteps} 步 · 有条件 {role.conditionalSteps} 步
      </li>)}</ul>
      {unused.length>0 && <p>{unused.map(role => "角色 "+role.position+"（"+bindingNames[role.binding]+"）").join("、")}未被步骤引用。</p>}
    </section>
  </details>;
}

function OptionCoverage({ side, preview }: { side: Side; preview: Preview }) {
  const stepsByOption = preview.inputChoiceCounts.map(count => Array<number>(count).fill(0));
  for (const condition of preview.stepConditions) {
    if (!condition) continue;
    const options = stepsByOption[condition.input - 1];
    const index = condition.option - 1;
    const prior = options?.[index];
    if (options && prior !== undefined) options[index] = prior + 1;
  }
  if (!stepsByOption.some(counts => counts.length > 0)) return null;

  return <details>
    <summary>核对选项覆盖</summary>
    <section aria-label={`${side}选项覆盖`} style={{ overflowWrap: "anywhere" }}>
      <p>候选步数按步骤条件的直接引用统计。</p>
      <ul>
        {stepsByOption.map((counts, inputIndex) => {
          if (counts.length === 0) return null;
          const used: string[] = [];
          const unused: number[] = [];
          for (const [optionIndex, count] of counts.entries()) {
            const option = optionIndex + 1;
            if (count > 0) used.push(`${option}（${count} 步）`);
            else unused.push(option);
          }
          return <li key={inputIndex}>
            {`输入 ${inputIndex + 1}`}
            {used.length > 0 && ` · 已引用选项 ${used.join("、")}`}
            {unused.length > 0 && ` · 未引用选项 ${unused.join("、")}`}
          </li>;
        })}
      </ul>
    </section>
  </details>;
}

type Selection = Partial<Record<number, number>>;

const branchLabels = {
  matches: "条件符合",
  skipped: "条件未满足",
  unknown: "待定",
};

const producerLabels = {
  matches: "来源符合预演条件",
  skipped: "来源因条件跳过",
  unknown: "来源待定",
  review: "来源暂缓（需事前审查）",
  blocked: "来源暂缓（前序交接受阻）",
};

function artifactEvidence(preview: Preview, selected: Selection) {
  const evidence = deriveRehearsalEvidence(preview, selected);
  const { statuses, traces } = evidence;

  return {
    ...evidence,
    blockers: [...traces].map(([position, { sources, origins, pending }]) => {
      const reason = [
        `直接受阻来源 ${sources.map(displaySource).join("、")}`,
        `已知起因 ${origins.map(from =>
          `${displaySource(from)}（${statuses[from - 1] === "review" ? "待事前审查" : branchLabels.skipped}）`,
        ).join("、")}`,
        ...(pending.length ? [`另有来源待定（${pending.map(displaySource).join("、")}）`] : []),
      ].join(" · ");
      return { position, reason, text: `${displaySource(position)} · 前序交接受阻 · ${reason}` };
    }),
    handoffs: preview.dataflowEdges.map(({ from, to, role }) => ({
      key: `${from}-${to}-${role}`,
      text: `第 ${from} 步 → 第 ${to} 步 · ${edgeNames[role]} · ${producerLabels[statuses[from - 1] ?? "unknown"]}`,
    })),
  };
}

const rehearsalStepLabels = {
  matches: "预演就绪",
  skipped: "条件未满足，跳过",
  unknown: "待定",
  review: "待事前审查",
  blocked: "前序交接受阻",
} satisfies Record<keyof typeof producerLabels, string>;

function RoleHandoffChecklist({ side, preview, evidence, selectionRevision }: {
  side: Side;
  preview: Preview;
  evidence: ReturnType<typeof artifactEvidence>;
  selectionRevision: number;
}) {
  const roles = preview.roleUsage
    .filter(role => role.unconditionalSteps + role.conditionalSteps > 0)
    .map(role => ({ ...role, ready: 0, conditions: [] as string[] }));
  const [rolePosition, setRolePosition] = useState(roles[0]?.position ?? 1);
  const { statuses, pendingByStep, blockers } = evidence;
  const byRole = new Map(roles.map(role => [role.position, role] as const));
  preview.stepRoleOrdinals.forEach((ordinal, index) => {
    const role = byRole.get(ordinal);
    if (!role) return;
    const status = statuses[index] ?? "unknown";
    if (status === "matches") role.ready++;
    const condition = preview.stepConditions[index];
    if (!condition) return;
    const branch = evidence.branches[index] ?? "unknown";
    const outcome = branch === "matches"
      ? `${branchLabels[branch]}，${rehearsalStepLabels[status]}` : branchLabels[branch];
    role.conditions.push(`${displaySource(index + 1)}需${displayCondition(condition)}（${outcome}）`);
  });

  return <section aria-label={`${side}角色交接清单`}>
    <h3>角色交接清单</h3>
    {roles.some(role => role.conditionalSteps > 0) && <ul aria-label={`${side}分支角色预演`}
      aria-live="polite" style={{ overflowWrap: "anywhere" }}>
      {roles.map(({ position, binding, ready, unconditionalSteps, conditionalSteps, conditions }) =>
        <li key={position}>{[
          `角色 ${position}（${bindingNames[binding]}） · 预演就绪 ${ready}/${unconditionalSteps + conditionalSteps} 步`,
          `无条件 ${unconditionalSteps} 步`,
          ...conditions,
        ].join(" · ")}</li>,
      )}
    </ul>}
    <label>核对角色
      <select value={rolePosition} onChange={event => setRolePosition(Number(event.currentTarget.value))}>
        {roles.map(({ position, binding }) => <option key={position} value={position}>
          {`角色 ${position}（${bindingNames[binding]}）`}
        </option>)}
      </select>
    </label>
    <ul aria-label="角色步骤" aria-live="polite">
      {preview.stepRoleOrdinals.map((ordinal, index) => {
        if (ordinal !== rolePosition) return null;
        const position = index + 1;
        const pendingInputs = sortedPositions((pendingByStep.get(position) ?? []).flatMap(step => {
          const condition = preview.stepConditions[step - 1];
          return condition ? [condition.input] : [];
        }));
        const blocker = blockers.find(row => row.position === position);
        return <li key={position}>
          <div>{`${displaySource(position)} · ${rehearsalStepLabels[statuses[index] ?? "unknown"]}`}</div>
          {pendingInputs.length > 0 && <div>{`待选输入 ${pendingInputs.join("、")}`}</div>}
          {blocker && <div>{blocker.reason}</div>}
          {preview.dataflowEdges.map(({ from, to, role }) => {
            const peer = from === position ? to : to === position ? from : undefined;
            if (peer === undefined) return null;
            const direction = from === position ? "发送至" : "接收自";
            return <div key={`${from}-${to}-${role}`}>
              {`${edgeNames[role]} · ${direction}角色 ${preview.stepRoleOrdinals[peer - 1]} ${displaySource(peer)}` +
                `（对方步骤${rehearsalStepLabels[statuses[peer - 1] ?? "unknown"]}）`}
            </div>;
          })}
        </li>;
      })}
    </ul>
    <label key={`${selectionRevision}:${rolePosition}`}>
      <input type="checkbox" autoComplete="off" /> 已人工核对清单（本次预演）
    </label>
  </section>;
}

function displayOption(option: number | undefined) {
  return option === undefined ? "未选择" : `选项 ${option}`;
}

function ReceiverRequirements({ side, preview, selected, evidence, focusInput }: {
  side: Side;
  preview: Preview;
  selected: Selection;
  evidence: ReturnType<typeof artifactEvidence>;
  focusInput: (input: number) => void;
}) {
  const receivers = useMemo(() => sortedPositions(preview.dataflowEdges.map(({ to }) => to))
    .map(step => ({ step, conflicts: deriveReceiverConditionConflicts(preview, step) })), [preview]);
  const [position, setPosition] = useState(receivers[0]?.step ?? 0);
  const conflicting = receivers.filter(receiver => receiver.conflicts.length > 0);
  const conflicts = conflicting.find(receiver => receiver.step === position)?.conflicts ?? [];
  const { branch, trigger, review, references } = deriveReceiverRequirements(preview, position, selected, evidence);

  function conditionLine({ step, input, option, selected: current }: NonNullable<typeof trigger>, locate = true) {
    return <div key={step}>
      {`${displaySource(step)}需要输入 ${input} 选择选项 ${option}，当前${
        current === undefined ? "未选择" : `为${displayOption(current)}`
      }`}
      {locate && <button className="btn small" type="button"
        onClick={() => focusInput(input)}>{`定位输入 ${input}`}</button>}
    </div>;
  }

  return <section aria-label={`${side}接收步骤要求`} style={{ overflowWrap: "anywhere" }}>
    {conflicting.length > 0 && <>
      <strong>条件冲突的接收步骤</strong>
      <ul aria-label="条件冲突的接收步骤"
        style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", padding: 0, listStyle: "none" }}>
        {conflicting.map(({ step, conflicts }) => <li key={step}>
          {`${displaySource(step)}（输入 ${conflicts.map(({ input }) => input).join("、")}）`}
        </li>)}
      </ul>
    </>}
    <label>按接收步骤核对
      <select value={position} onChange={event => setPosition(Number(event.currentTarget.value))}
        style={{ maxInlineSize: "100%" }}>
        {receivers.map(({ step, conflicts }) => <option key={step} value={step}>
          {`${displaySource(step)} · 角色 ${preview.stepRoleOrdinals[step - 1]}${conflicts.length ? " · 条件冲突" : ""}`}
        </option>)}
      </select>
    </label>
    <div aria-live="polite">
      {conflicts.length > 0 && <>
        <p><strong>此交接的条件无法同时满足</strong></p>
        {conflicts.map(({ input, requirements }) => <p key={input}>
          <span>{`输入 ${input}：${requirements.map(({ step, option }) =>
            `${displaySource(step)}需要${displayOption(option)}`,
          ).join("，")}。`}</span>{" "}
          <button className="btn small" type="button" onClick={() => focusInput(input)}>
            {`定位输入 ${input}`}
          </button>
        </p>)}
        <p>更改预演选择无法解决，请核对工作流定义。</p>
      </>}
      {branch !== "matches" && <p>{`${displaySource(position)} · ${rehearsalStepLabels[branch]}`}</p>}
      {trigger && conditionLine(trigger, branch === "unknown")}
      {review && <p>{`${displaySource(position)} · 待事前审查`}</p>}
      {references.length > 0 && <ul aria-label="接收引用">
        {references.map(({ from, role, status, origins }) => <li key={`${from}-${role}`}>
          <div>{`${edgeNames[role]} · ${displaySource(from)} · ${
            status === "matches" ? "符合预演条件" : rehearsalStepLabels[status]
          }`}</div>
          {origins.map(origin => {
            if (origin.kind === "condition") return conditionLine(origin);
            return origin.step === from ? null :
              <div key={origin.step}>{`${displaySource(origin.step)} · 待事前审查`}</div>;
          })}
        </li>)}
      </ul>}
    </div>
  </section>;
}

const scenarioChangeLabels = {
  run: "改为预计进入",
  skip: "改为预计跳过",
  unchanged: "预测未变",
  unknown: "预测待定",
  added: "新增位置",
  removed: "移除位置",
};

function scenarioRequirementText(fact: WorkflowRecipeScenarioRequirement) {
  const step = displaySource(fact.step);
  if (fact.kind === "reference") return `${edgeNames[fact.role]} · ${step}`;
  const via = fact.via !== undefined && fact.via !== fact.step ? ` · 经${displaySource(fact.via)}传递` : "";
  if (fact.kind === "review") return `${step}待事前审查${via}`;
  const selection = fact.selected === undefined ? "当前未选择（待定）" : `当前选项 ${fact.selected}`;
  return `${step}需要${displayCondition(fact)} · ${selection}${via}`;
}

function ScenarioSummary({ text }: { text: string }) {
  const [copyStatus, setCopyStatus] = useState("");
  const copyAttempt = useRef(0);

  async function copy(button: HTMLButtonElement) {
    const isVisible = () => button.isConnected && !button.closest("details:not([open])");
    if (!isVisible()) return;
    const attempt = ++copyAttempt.current;
    setCopyStatus("");
    let status: string;
    try {
      await navigator.clipboard.writeText(text);
      status = "已复制分支情景摘要。";
    } catch {
      status = "无法写入剪贴板。请从只读文本框手动复制。";
    }
    if (attempt === copyAttempt.current && isVisible()) setCopyStatus(status);
  }

  return <>
    <label>分支情景摘要（只读）<textarea rows={6} readOnly spellCheck={false}
      style={{ display: "block", inlineSize: "100%", boxSizing: "border-box" }} value={text} />
    </label>
    <button className="btn small" type="button" onClick={event => void copy(event.currentTarget)}>
      复制分支情景摘要
    </button>
    <div aria-live="polite">{copyStatus}</div>
  </>;
}

function ScenarioComparison({ before, after, open }: { before: Preview; after: Preview; open: boolean }) {
  const [alignment, setAlignment] = useState<Awaited<ReturnType<typeof alignWorkflowRecipeScenarioInputs>>>();
  const [selected, setSelected] = useState<Selection>({});
  const [cleared, setCleared] = useState<Selection | null>(null);
  const clearButton = useRef<HTMLButtonElement>(null);
  const [changesOnly, setChangesOnly] = useState(false);
  const [requirementsOnly, setRequirementsOnly] = useState(false);
  const [showDeltaText, setShowDeltaText] = useState(false);
  useEffect(() => {
    let active = true;
    void alignWorkflowRecipeScenarioInputs(before, after).then(result => {
      if (active) setAlignment(result);
    });
    return () => { active = false; };
  }, [before, after]);

  if (alignment?.kind !== "aligned") {
    const messages = {
      unavailable: "当前环境无法核对分支输入。",
      "different-definition": "工作流定义标识不同，无法比较分支情景。",
      "missing-input": "至少一个分支输入仅在一版中声明，无法比较分支情景。",
      "changed-choices": "至少一个分支输入的选项内容或顺序有变化，无法比较分支情景。",
      "ambiguous-input": "无法唯一对应分支输入，无法比较分支情景。",
    };
    return <p role="status">{alignment ? messages[alignment.kind] : "正在核对分支输入。"}</p>;
  }

  const nextSelected: Selection = Object.fromEntries(
    alignment.inputs.map(input => [input.after, selected[input.before]]),
  );
  const nextInputPositions = new Map(alignment.inputs.map(input => [input.before, input.after] as const));
  function branch(condition: Preview["stepConditions"][number] | undefined, choices: Selection) {
    if (condition === undefined) return undefined;
    const status = rehearsalStatus(condition, choices);
    const requirement = condition ? displayCondition(condition) : "无条件";
    return { status, text: `${requirement}（${branchLabels[status]}）` };
  }

  const counts = { run: 0, skip: 0, unchanged: 0, unknown: 0, added: 0, removed: 0 };
  const rows = Array.from({ length: Math.max(before.stepCount, after.stepCount) }, (_, index) => {
    const position = index + 1;
    const oldCondition = before.stepConditions[index];
    const newCondition = after.stepConditions[index];
    const oldBranch = branch(oldCondition, selected);
    const newBranch = branch(newCondition, nextSelected);
    let change: keyof typeof counts;
    if (!oldBranch) change = "added";
    else if (!newBranch) change = "removed";
    else if (oldBranch.status === "unknown" || newBranch.status === "unknown") change = "unknown";
    else if (oldBranch.status === newBranch.status) change = "unchanged";
    else change = newBranch.status === "matches" ? "run" : "skip";
    counts[change]++;

    const changed = change === "run" || change === "skip";
    const structural = change === "added" || change === "removed" ? ` · ${scenarioChangeLabels[change]}` : "";
    const text = [
      `${displaySource(position)}${structural}`,
      `旧版 ${oldBranch?.text ?? "无此位置"}`,
      `新版 ${newBranch?.text ?? "无此位置"}`,
    ];
    if (changed) text.push(scenarioChangeLabels[change]);
    const requirementChanged = (oldCondition ? nextInputPositions.get(oldCondition.input) : undefined) !== newCondition?.input ||
      oldCondition?.option !== newCondition?.option;
    if (change === "unchanged" && requirementChanged) text.push("记录的条件要求有变化");
    return { position, changed, text: text.join(" · ") };
  });
  const countsText = (Object.keys(counts) as (keyof typeof counts)[])
    .map(change => `${scenarioChangeLabels[change]} ${counts[change]}`).join(" · ");
  const visibleRows = changesOnly ? rows.filter(row => row.changed) : rows;
  const noChanges = "当前选择下没有可判定的预测变化。";
  const hasReceivers = before.dataflowEdges.length > 0 || after.dataflowEdges.length > 0;
  const requirements = compareWorkflowRecipeScenarioRequirements(before, after, alignment, selected);
  const receiverRows = requirements.kind === "compared" ? requirements.rows.map(({ before: old, after: next, facts }) => {
    const from = old ? `旧版第 ${old.position} 步` : "旧版无接收方";
    const to = next ? `新版第 ${next.position} 步` : "新版无接收方";
    const addedOrRemoved = !old ? "新增接收方 · " : !next ? "移除接收方 · " : "";
    return {
      key: old ? `old-${old.position}` : `new-${next?.position}`,
      changed: !old || !next || facts.some(({ kind }) => kind === "added" || kind === "removed"),
      text: `${addedOrRemoved}${from} → ${to} · ` +
        `${old ? rehearsalStepLabels[old.status] : "无"} → ${next ? rehearsalStepLabels[next.status] : "无"}`,
      details: facts.map(({ before, after, kind }) => {
        const previous = before && scenarioRequirementText(before);
        const current = after && scenarioRequirementText(after);
        if (previous && current) return previous === current ? previous : `旧版 ${previous} → 新版 ${current}`;
        if (kind === "unknown") return `另一版待定 · ${previous ? `旧版 ${previous}` : `新版 ${current}`}`;
        return previous ? `移除要求 · 旧版 ${previous}` : `新增要求 · 新版 ${current}`;
      }),
    };
  }) : [];
  const visibleReceivers = requirementsOnly ? receiverRows.filter(row => row.changed) : receiverRows;
  const noRequirementChanges = requirements.kind === "compared" ? "当前情景无接收要求变化。" : "无法核对接收要求。";
  const predictionNote = "按两版各自的步骤位置比较条件预测。未执行工作流。";
  const partialAlignment = alignment.inputs.length !== before.inputChoiceCounts.length ||
    alignment.inputs.length !== after.inputChoiceCounts.length;
  const summaryText = [
    "分支情景摘要",
    predictionNote,
    partialAlignment ? "输入对齐 · 部分（仅核对分支输入）" : "输入对齐 · 完整",
    changesOnly ? "仅显示预测变化" : "全部位置",
    `预测变化 ${counts.run + counts.skip} · ${countsText}`,
    ...alignment.inputs.map(input =>
      `旧版输入 ${input.before} → 新版输入 ${input.after} · ${displayOption(selected[input.before])}`,
    ),
    ...(visibleRows.length ? visibleRows.map(row => row.text) : [noChanges]),
  ].join("\n");
  return <>
    <p>{predictionNote}</p>
    {alignment.inputs.map(input => <div key={input.before}>
      <label>
        {`旧版输入 ${input.before} → 新版输入 ${input.after}`}
        <select value={selected[input.before] ?? ""} onChange={event => {
          const index = event.currentTarget.selectedIndex;
          const option = index > 0 && index <= input.count ? index : undefined;
          setCleared(null);
          setSelected(current => ({ ...current, [input.before]: option }));
        }}>
          <option value="">{displayOption(undefined)}</option>
          {Array.from({ length: input.count }, (_, index) => {
            const option = index + 1;
            return <option key={option} value={option}>{displayOption(option)}</option>;
          })}
        </select>
      </label>
    </div>)}
    <button ref={clearButton} className="btn small" type="button" onClick={() => {
      if (!Object.values(selected).some(option => option !== undefined)) return;
      setCleared(selected);
      setSelected({});
    }}>清空情景选择</button>
    {cleared && <button className="btn small" type="button" onClick={() => {
      setSelected(cleared);
      setCleared(null);
      clearButton.current?.focus();
    }}>撤销清空情景选择</button>}
    <label>
      <input type="checkbox" checked={changesOnly}
        onChange={event => setChangesOnly(event.currentTarget.checked)} />
      仅显示预测变化
    </label>
    <p role="status" aria-label="分支预测统计">{countsText}</p>
    {visibleRows.length === 0 && <p>{noChanges}</p>}
    <ul aria-label="分支位置比较" aria-live="polite">
      {visibleRows.map(({ position, text }) => <li key={position}>{text}</li>)}
    </ul>
    {hasReceivers && <section aria-label="接收要求变化" style={{ overflowWrap: "anywhere" }}>
      <h3>接收要求变化</h3>
      <label>
        <input type="checkbox" checked={requirementsOnly}
          onChange={event => setRequirementsOnly(event.currentTarget.checked)} />
        仅显示要求变化
      </label>
      <div aria-live="polite">
        {visibleReceivers.length ? <ul aria-label="接收要求比较">
          {visibleReceivers.map(row => <li key={row.key}>
            {row.text}
            {row.details.length > 0 && <ul>
              {row.details.map((text, index) => <li key={index}>{text}</li>)}
            </ul>}
          </li>)}
        </ul> : <p>{noRequirementChanges}</p>}
      </div>
    </section>}
    <details onToggle={event => {
      if (event.target === event.currentTarget) setShowDeltaText(event.currentTarget.open);
    }}>
      <summary>查看分支情景摘要</summary>
      {open && showDeltaText && <ScenarioSummary key={summaryText} text={summaryText} />}
    </details>
  </>;
}

function Rehearsal({ side, preview, inspectionOpen }: { side: Side; preview: Preview; inspectionOpen: boolean }) {
  const [{ selected, selectionRevision }, setSelection] = useState<{ selected: Selection; selectionRevision: number }>({
    selected: {}, selectionRevision: 0,
  });
  const [open, setOpen] = useState(false);
  const [decisionsOnly, setDecisionsOnly] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const inputSelectors = useRef<Record<number, HTMLSelectElement | null>>({});
  const hasConditions = preview.stepConditions.some(Boolean);
  const choiceInputs = hasConditions ? preview.inputChoiceCounts.flatMap((count, index) =>
    count ? [{ input: index + 1, count }] : [],
  ) : [];
  const evidence = artifactEvidence(preview, selected);
  const { branches, blockers, handoffs } = evidence;
  const branchRows = hasConditions ? branches.flatMap((branch, index) => {
    if (decisionsOnly && preview.stepConditions[index] === null) return [];
    const position = index + 1;
    return [{ position, text: `${displaySource(position)} · ${branchLabels[branch]}` }];
  }) : [];
  const missingInputs = new Map<number, number[]>();
  preview.stepConditions.forEach((condition, index) => {
    if (!condition || selected[condition.input] !== undefined) return;
    const steps = missingInputs.get(condition.input) ?? [];
    steps.push(index + 1);
    missingInputs.set(condition.input, steps);
  });

  const conditionControls = hasConditions && <section aria-label={`${side}条件预演`}>

    <p>分支决策按所选选项判断。</p>
    <div aria-live="polite">{missingInputs.size > 0 &&
      `请选择${[...missingInputs]
        .sort(([left], [right]) => left - right)
        .map(([input, steps]) => `输入 ${input}（第 ${steps.join("、")} 步）`).join("、")}的选项。`
    }</div>
    {choiceInputs.map(({ input, count }) =>
      <div key={input}>
        <label>
          {`输入 ${input}`}
          <select value={selected[input] ?? ""} onChange={event => {
            const index = event.currentTarget.selectedIndex;
            const option = index > 0 && index <= count ? index : undefined;
            setSelection(current => ({
              selected: { ...current.selected, [input]: option },
              selectionRevision: current.selectionRevision + 1,
            }));
          }} ref={element => { inputSelectors.current[input] = element; }}>
            <option value="">{displayOption(undefined)}</option>
            {Array.from({ length: count }, (_, index) => {
              const option = index + 1;
              return <option key={option} value={option}>{displayOption(option)}</option>;
            })}
          </select>
        </label>
      </div>,
    )}
    <button className="btn small" type="button"
      onClick={() => setSelection(current => ({ selected: {}, selectionRevision: current.selectionRevision + 1 }))}>
      {`清空${side}预演选择`}
    </button>
    <label>
      <input type="checkbox" checked={decisionsOnly}
        onChange={event => setDecisionsOnly(event.currentTarget.checked)} />
      仅显示分支决策
    </label>
    <ul aria-live="polite">
      {branchRows.map(({ position, text }) => <li key={position}>{text}</li>)}
    </ul>
  </section>;

  return <details onToggle={event => {
    if (event.target === event.currentTarget) setOpen(event.currentTarget.open);
  }}>
    <summary>{hasConditions ? "预演条件分支" : handoffs.length ? "预演产物交接" : "预演角色交接"}</summary>
    {conditionControls}
    {handoffs.length > 0 && <>
      <p>产物交接按定义预演。实际产物和核对结果需在运行时核验。</p>
      <div aria-live="polite">
        {blockers.length > 0 && <ul aria-label={`${side}交接受阻步骤`}>
          {blockers.map(({ position, text }) => <li key={position}>{text}</li>)}
        </ul>}
      </div>
      <ul aria-label={`${side}产物交接预演`} aria-live="polite">
        {handoffs.map(({ key, text }) => <li key={key}>{text}</li>)}
      </ul>
      <ReceiverRequirements
        side={side} preview={preview} selected={selected} evidence={evidence}
        focusInput={input => inputSelectors.current[input]?.focus()} />
    </>}
    {inspectionOpen && open && <RoleHandoffChecklist
      side={side} preview={preview} evidence={evidence} selectionRevision={selectionRevision}
    />}
    {(hasConditions || handoffs.length > 0) && <button className="btn small" type="button" aria-expanded={showReceipt}
      onClick={() => setShowReceipt(current => !current)}>
      {showReceipt ? "隐藏预演回执" : "显示预演回执"}
    </button>}
    {showReceipt && <label>预演回执（只读）<textarea aria-label="预演回执（只读）" rows={6} readOnly spellCheck={false}
      style={{ display: "block", inlineSize: "100%", boxSizing: "border-box" }}
      value={[
        `${side}预演回执`,
        "仅按定义预演，未执行工作流。",
        ...choiceInputs.map(({ input }) => `输入 ${input} · ${displayOption(selected[input])}`),
        ...branchRows.map(({ text }) => text),
        ...blockers.map(({ text }) => text),
        ...handoffs.map(({ text }) => text),
      ].join("\n")} />
    </label>}
  </details>;
}

function invalidPane(error: unknown): InvalidPane {
  return error instanceof WorkflowRecipeValidationError ? error.reason : "invalid";
}

function resultOf(pane: Pane) {
  return typeof pane === "object" ? pane : null;
}

export default function WorkflowRecipePreview() {
  const generations = useRef<Record<Side, number>>({ 旧版: 0, 新版: 0 });
  const pickers = useRef<Record<Side, HTMLInputElement | null>>({ 旧版: null, 新版: null });
  const pastedInputs = useRef<Record<Side, HTMLTextAreaElement | null>>({ 旧版: null, 新版: null });
  const draftStart = useRef<HTMLElement>(null);
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [scenarioOpen, setScenarioOpen] = useState(false);
  const [showExample, setShowExample] = useState(false);
  const [panes, setPanes] = useState<Record<Side, { pane: Pane; revision: number; starter?: StarterKind }>>({
    旧版: { pane: null, revision: 0 },
    新版: { pane: null, revision: 0 },
  });
  const [draftResult, setDraftResult] = useState<DraftResult | null>(null);
  const [draftReplacement, setDraftReplacement] = useState<{
    side: Side;
    revision: number;
    pane: Pane;
  } | null>(null);
  const draftPreview = draftResult && "preview" in draftResult ? draftResult.preview : null;

  function updateDraftResult(result: DraftResult | null) {
    setDraftResult(result);
    setDraftReplacement(null);
  }

  function setPane(side: Side, pane: Pane, revision = ++generations.current[side], starter?: StarterKind) {
    if (generations.current[side] !== revision) return revision;
    setPanes(current => ({ ...current, [side]: { pane, revision, starter } }));
    return revision;
  }
  function previewPastedJson(side: Side) {
    const input = pastedInputs.current[side];
    if (!input) return;
    const source = input.value;
    input.value = "";
    if (source.length > maxRecipeBytes || new TextEncoder().encode(source).byteLength > maxRecipeBytes) {
      setPane(side, "oversize");
      return;
    }
    try {
      setPane(side, previewWorkflowRecipe(source));
    } catch (error) {
      setPane(side, invalidPane(error));
    }
  }
  async function openFile(side: Side, picker: HTMLInputElement, file: File) {
    if (file.size > maxRecipeBytes) { setPane(side, "oversize"); return; }
    const revision = setPane(side, "reading");
    try {
      const bytes = await file.arrayBuffer();
      if (!picker.isConnected || generations.current[side] !== revision) return;
      if (bytes.byteLength > maxRecipeBytes) { setPane(side, "oversize", revision); return; }
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let source: string;
      try {
        source = decoder.decode(bytes);
      } catch {
        setPane(side, "malformed", revision);
        return;
      }
      setPane(side, previewWorkflowRecipe(source), revision);
    } catch (error) {
      if (picker.isConnected) setPane(side, invalidPane(error), revision);
    }
  }
  const old = resultOf(panes.旧版.pane);
  const next = resultOf(panes.新版.pane);
  const diff = old && next ? compare(old, next) : null;
  const dataflowPanes = sides.flatMap(side => {
    const result = resultOf(panes[side].pane);
    return result ? [{ side, edges: result.dataflowEdges }] : [];
  });

  return <details className="settings-local-inspection" onToggle={event => {
    if (event.target === event.currentTarget) setInspectionOpen(event.currentTarget.open);
  }}>
    <summary>预览工作流定义</summary>
    <button className="btn small" type="button" aria-expanded={showExample}
      onClick={() => setShowExample(current => !current)}>
      查看内置文本工作流示例（含提示词）
    </button>
    {showExample && <section aria-label="内置文本工作流示例">
      <p>此处只显示内置示例的 JSON 和步骤提示词，不读取草稿，不创建或运行工作流。</p>
      <label>示例 JSON（只读）<textarea rows={8} readOnly spellCheck={false}
        style={{ inlineSize: "100%", boxSizing: "border-box" }}
        value={workflowRecipeStarterJson("text")} /></label>
      <button className="btn small" type="button" onClick={() => {
        setShowExample(false);
        draftStart.current?.focus();
      }}>返回草稿</button>
    </section>}
    <section aria-label="工作流草稿" ref={draftStart} tabIndex={-1}>
      <WorkflowDraftBuilder result={draftResult} onResultChange={updateDraftResult} />
    </section>
    <section aria-label="工作流离线预览">
      <p>每栏可粘贴 JSON 后点击预览，或选择本地 JSON 文件（每栏最多 64 KiB）。两栏都有预览时可比较步骤与选项列表。不保存原文，不导入或执行。</p>
      {sides.map(side => {
        const { pane, revision, starter } = panes[side];
        const result = resultOf(pane);
        return <fieldset key={side} style={{ minInlineSize: 0 }}>
          <legend>{side}</legend>
          <label>{side} JSON<textarea rows={2} spellCheck={false} autoComplete="off"
            style={{ display: "block", inlineSize: "100%", boxSizing: "border-box" }}
            ref={element => { pastedInputs.current[side] = element; }}/></label>
          <button className="btn small" type="button" onClick={() => previewPastedJson(side)}>
            预览{side} JSON
          </button>
          <input hidden type="file" accept=".json,application/json"
            ref={element => { pickers.current[side] = element; }}
            onChange={event => {
              const picker = event.currentTarget;
              const file = picker.files?.[0];
              picker.value = "";
              if (file) void openFile(side, picker, file);
            }}/>
          <button className="btn small" type="button" onClick={()=>pickers.current[side]?.click()}>
            选择{side} JSON 文件
          </button>
          {draftPreview && <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button className="btn small" type="button" onClick={() => {
              if (pane === null) {
                setDraftReplacement(null);
                setPane(side, draftPreview);
              } else {
                setDraftReplacement({ side, revision, pane });
              }
            }}>预览草稿到{side}</button>
            {draftReplacement?.side === side && draftReplacement.revision === revision && draftReplacement.pane === pane && <>
              <button className="btn small" type="button" onClick={() => {
                setDraftReplacement(null);
                if (generations.current[side] === revision) setPane(side, draftPreview);
              }}>替换{side}</button>
              <button className="btn small" type="button"
                onClick={() => setDraftReplacement(null)}>取消替换{side}</button>
            </>}
          </div>}
          <details>
            <summary>{side}离线入门示例</summary>
            <p>只预览虚构的示例，不创建或运行工作流。</p>
            <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
              {starterKinds.map(kind=><button key={kind} className="btn small" type="button"
                style={{maxInlineSize:"100%",whiteSpace:"normal",overflowWrap:"anywhere"}}
                onClick={()=>{
                  try { setPane(side,previewWorkflowRecipe(workflowRecipeStarterJson(kind)),undefined,kind); }
                  catch (error) { setPane(side,invalidPane(error)); }
                }}>
                {pane ? `用 ${outputNames[kind]} 示例替换${side}预览` : `预览 ${outputNames[kind]} 示例`}
              </button>)}
            </div>
          </details>
          {starter && <details><summary>查看示例 JSON</summary>
            <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{workflowRecipeStarterJson(starter)}</pre>
          </details>}
          {pane && <button className="btn small" type="button"
            onClick={() => setPane(side, null)}>清空{side}</button>}
          {pane && <p role="status">{
            pane === "reading" ? `正在读取${side}。`
              : pane === "oversize" ? `${side} JSON 超过 64 KiB。`
              : typeof pane === "string" ? `${side}无法预览：${pane === 'invalid' ? '无法读取文件或解析定义。' : errorLabels[pane]}`
              : `${side}结构已预览，未验证可运行性。`
          }</p>}
          {result && <dl>
            <dt>声明步骤</dt><dd>{result.stepCount}</dd>
            <dt>角色绑定</dt><dd>{result.roleBindings.map(role => bindingNames[role]).join("、") || "未声明"}</dd>
            <dt>声明产物</dt><dd>{result.outputKinds.map(kind => outputNames[kind]).join("、") || "未声明"}</dd>
          </dl>}
          {result && result.outputKinds.length > 0 && <details key={`outputs-${revision}`}>
            <summary>查看产物声明步骤</summary>
            <ul aria-label={`${side}产物声明步骤`}>
              {result.stepShapes.map(({ output, condition }, index) => output === undefined ? null :
                <li key={index}>
                  {`第 ${index + 1} 步 · ${outputNames[output]}${condition ? "（有条件）" : ""}`}
                </li>,
              )}
            </ul>
          </details>}
          {result && <ReproducibilityRequirements side={side} preview={result} />}
          {result && <RoleBindingChecklist side={side} preview={result} />}
          {result && <OptionCoverage side={side} preview={result} />}
          {result && <Rehearsal key={revision} side={side} preview={result} inspectionOpen={inspectionOpen} />}
        </fieldset>;
      })}
      {diff !== null && <p role="status" aria-label="结构差异">{diff.length
        ? `${diff.length} 个步骤位置有差异。` : "所比较的步骤结构一致。"}</p>}
      {!!diff?.length && <ul aria-label="步骤位置差异">
        {diff.map(change => <li key={change}>{change}</li>)}
      </ul>}
      {old && next && <ReferenceComparison before={old} after={next} />}
      {old && next && <RoleComparison before={old} after={next} />}
      {old && next && <ChoiceComparison
        key={`${panes.旧版.revision}:${panes.新版.revision}`} before={old} after={next}
      />}
      {old && next && (old.stepConditions.some(Boolean) || next.stepConditions.some(Boolean)) && <details onToggle={event => {
        if (event.target === event.currentTarget) setScenarioOpen(event.currentTarget.open);
      }}>
        <summary>比较分支情景</summary>
        <section aria-label="分支情景比较">
          <ScenarioComparison key={`${panes.旧版.revision}:${panes.新版.revision}`} before={old} after={next}
            open={inspectionOpen && scenarioOpen}
          />
        </section>
      </details>}
      {(old || next) && <details>
        <summary>工作流兼容性摘要</summary>
        <CompatibilitySummary key={`${panes.旧版.revision}:${panes.新版.revision}`} old={old} next={next} />
      </details>}
      {dataflowPanes.length > 0 && <section aria-label="工作流数据流清单">
        <h3>工作流数据流清单</h3>
        <p>仅供逻辑审阅，此处未核验产物或核对结果。</p>
        {dataflowPanes.map(({ side, edges }) => <section key={side} aria-label={`${side}数据流`}>
          <h4>{side}</h4>
          {edges.length ? <ul>
            {edges.map(({ from, to, role }) => <li key={`${from}-${to}-${role}`}>
              第 {from} 步 → 第 {to} 步 · {edgeNames[role]}
            </li>)}
          </ul> : <p>未声明数据流引用。</p>}
        </section>)}
      </section>}
    </section>
  </details>;
}
