import { useState } from "react";
import { previewWorkflowRecipe } from "./workflow-recipe-preview";

const outputNames = { text: "文本", commit: "Git 提交", artifact: "产物与 SHA-256", "artifact-check": "核对前序产物" } as const;
const bindingNames = { invoker: "调用方", team: "小队" } as const;
const sides = ["旧版", "新版"] as const;
type Side = (typeof sides)[number];
type Preview = ReturnType<typeof previewWorkflowRecipe>;
type Pane = Preview | "invalid" | null;
type Step = Preview["stepShapes"][number];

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

function display(value: Step[keyof Step]) {
  if (typeof value === "boolean") return value ? "有" : "无";
  if (value === undefined) return "未声明";
  if (value === "invoker" || value === "team") return bindingNames[value];
  return outputNames[value];
}

function compare(before: Preview, after: Preview) {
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
      return changes.length ? [`${position} ${changes.join("、")}`] : [];
    });
}

type Selection = Partial<Record<number, number>>;

function rehearsalStatus(
  condition: Preview["stepConditions"][number],
  selected: Selection,
) {
  if (condition === null) return "条件符合";
  const option = selected[condition.input];
  if (option === undefined) return "待定";
  return option === condition.option ? "条件符合" : "条件未满足";
}

function ConditionRehearsal({ side, preview }: { side: Side; preview: Preview }) {
  const [selected, setSelected] = useState<Selection>({});

  return <details><summary>预演条件分支</summary><section aria-label={`${side}条件预演`}>

    <p>仅判断声明的选项是否匹配，不执行，不判断依赖或产物是否可用。</p>
    {preview.inputChoiceCounts.map((count, index) => {
      if (count === 0) return null;
      const input = index + 1;
      return <div key={input}>
        <label>
          {`输入 ${input}`}
          <select value={selected[input] ?? ""} onChange={event => {
            const index = event.currentTarget.selectedIndex;
            const option = index > 0 && index <= count ? index : undefined;
            setSelected(current => ({ ...current, [input]: option }));
          }}>
            <option value="">未选择</option>
            {Array.from({ length: count }, (_, index) => {
              const option = index + 1;
              return <option key={option} value={option}>{`选项 ${option}`}</option>;
            })}
          </select>
        </label>
      </div>;
    })}
    <ul aria-live="polite">
      {preview.stepConditions.map((condition, index) =>
        <li key={index}>{`第 ${index + 1} 步 · ${rehearsalStatus(condition, selected)}`}</li>
      )}
    </ul>
  </section></details>;
}

export default function WorkflowRecipePreview() {
  const [panes, setPanes] = useState<Record<Side, { pane: Pane; revision: number }>>({
    旧版: { pane: null, revision: 0 },
    新版: { pane: null, revision: 0 },
  });

  function setPane(side: Side, pane: Pane) {
    setPanes(current => ({
      ...current,
      [side]: { pane, revision: current[side].revision + 1 },
    }));
  }

  const old = panes.旧版.pane;
  const next = panes.新版.pane;
  const diff = old && old !== "invalid" && next && next !== "invalid"
    ? compare(old, next)
    : null;
  const dataflowPanes = sides.flatMap(side => {
    const { pane } = panes[side];
    return pane && pane !== "invalid" ? [{ side, edges: pane.dataflowEdges }] : [];
  });

  return <details className="settings-local-inspection">
    <summary>预览工作流定义</summary>
    <section aria-label="工作流离线预览">
      <p>可粘贴一份定义预览，或粘贴旧版和新版比较对应步骤。只比较所列结构，不保存原文，不导入或执行。</p>
      {sides.map(side => {
        const { pane, revision } = panes[side];
        const result = pane === "invalid" ? null : pane;
        return <fieldset key={side} style={{ minInlineSize: 0 }}>
          <legend>{side}</legend>
          <label>{side} JSON<textarea rows={2} value="" spellCheck={false}
            placeholder="按 Ctrl+V 粘贴" onChange={() => {}}
            onPaste={event => {
              event.preventDefault();
              try {
                setPane(side, previewWorkflowRecipe(event.clipboardData.getData("text/plain")));
              } catch {
                setPane(side, "invalid");
              }
            }}/></label>
          {pane && <button className="btn small" type="button"
            onClick={() => setPane(side, null)}>清空{side}</button>}
          {pane && <p role="status">{pane === "invalid"
            ? `${side}无法预览，格式不支持或引用无效。`
            : result ? `${side}结构已预览，未验证可运行性。` : ""}</p>}
          {result && <dl>
            <dt>声明步骤</dt><dd>{result.stepCount}</dd>
            <dt>角色绑定</dt><dd>{result.roleBindings.map(role => bindingNames[role]).join("、") || "未声明"}</dd>
            <dt>输入形式</dt><dd>{result.inputChoiceCounts.map(count => count ? `${count} 项选择` : "自由文本").join("、") || "未声明"}</dd>
            <dt>声明产物</dt><dd>{result.outputKinds.map(kind => outputNames[kind]).join("、") || "未声明"}</dd>
          </dl>}
          {result?.stepConditions.some(Boolean) && <ConditionRehearsal key={revision} side={side} preview={result} />}
        </fieldset>;
      })}
      {diff !== null && <p role="status" aria-label="结构差异">{diff.length
        ? `${diff.length} 个步骤位置有差异。` : "所比较的步骤结构一致。"}</p>}
      {!!diff?.length && <ul aria-label="步骤位置差异">
        {diff.map(change => <li key={change}>{change}</li>)}
      </ul>}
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
