import { useState } from "react";
import { previewWorkflowRecipe } from "./workflow-recipe-preview";

const nameFields = [
  { key: "workflow", label: "工作流名称" },
  { key: "owner", label: "负责人角色名称" },
  { key: "first", label: "第一步名称" },
  { key: "second", label: "第二步名称" },
] as const;

const promptFields = [
  { key: "first", label: "第一步提示词" },
  { key: "second", label: "第二步提示词" },
] as const;

const maxNameLength = 160;
const maxPromptLength = 4096;
const fieldStyle = {
  boxSizing: "border-box",
  inlineSize: "100%",
  minInlineSize: 0,
} as const;

type NameKey = (typeof nameFields)[number]["key"];
type Draft = {
  names: Record<NameKey, string>;
  prompts: Record<(typeof promptFields)[number]["key"], string | null>;
  binding: "invoker" | "team";
  handoff: boolean;
};
export type DraftResult =
  | { json: string; preview: ReturnType<typeof previewWorkflowRecipe> }
  | { error: string };

export default function WorkflowDraftBuilder({ result, onResultChange }: {
  result: DraftResult | null;
  onResultChange: (result: DraftResult | null) => void;
}) {
  const [draft, setDraft] = useState<Draft>({
    names: { workflow: "", owner: "", first: "", second: "" },
    prompts: { first: null, second: null },
    binding: "invoker",
    handoff: false,
  });
  const missingNames = nameFields.filter(({ key }) => !draft.names[key].trim());
  const invalidPrompts = promptFields.filter(({ key }) => {
    const prompt = draft.prompts[key];
    return prompt !== null && (!prompt.trim() || prompt.length > maxPromptLength);
  });
  const canShowJson = missingNames.length === 0 && invalidPrompts.length === 0;
  const json = result && "json" in result ? result.json : undefined;

  function edit(update: Partial<Draft>) {
    setDraft(current => ({ ...current, ...update }));
    onResultChange(null);
  }

  function showJson() {
    if (!canShowJson) return;

    const { names, prompts, binding, handoff } = draft;
    const owner = "owner";
    const firstStep = "prepare";
    const source = JSON.stringify({
      schemaVersion: 1,
      id: "workflow-draft",
      name: names.workflow.trim(),
      version: "1.0.0",
      inputs: [],
      roles: [{ id: owner, name: names.owner.trim(), binding }],
      steps: [
        {
          id: firstStep,
          name: names.first.trim(),
          role: owner,
          prompt: prompts.first ?? (handoff ? "整理已有材料，形成供核对的产物。" : "整理已有材料的要点。"),
          output: handoff ? "artifact" : "text",
        },
        {
          id: "follow-up",
          name: names.second.trim(),
          role: owner,
          prompt: prompts.second ?? (handoff ? "核对前一步的产物并记录结果。" : "概括已整理的要点。"),
          ...(handoff
            ? { output: "artifact-check", artifactSource: firstStep }
            : { output: "text" }),
        },
      ],
    }, null, 2);

    try {
      onResultChange({ json: source, preview: previewWorkflowRecipe(source) });
    } catch {
      onResultChange({ error: "草稿未通过工作流格式检查。" });
    }
  }

  return <details onToggle={event => { if (!event.currentTarget.open) onResultChange(null); }}>
    <summary>编写两步工作流草稿</summary>
    <section aria-label="离线工作流草稿"
      style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>
      <p>草稿只在当前页面保留，不保存、不执行。名称均为必填项，每项最多 {maxNameLength} 个字符。</p>
      {nameFields.map(({ key, label }) => <label key={key}>
        {label}
        <input type="text" value={draft.names[key]} required maxLength={maxNameLength}
          autoComplete="off" style={fieldStyle}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault();
          }}
          onChange={event => edit({
            names: { ...draft.names, [key]: event.currentTarget.value },
          })} />
      </label>)}
      <label>
        负责人角色绑定
        <select value={draft.binding} style={fieldStyle}
          onChange={event => edit({
            binding: event.currentTarget.value === "team" ? "team" : "invoker",
          })}>
          <option value="invoker">调用方</option>
          <option value="team">小队</option>
        </select>
      </label>
      <label>
        <input type="checkbox" checked={draft.handoff}
          onChange={event => edit({ handoff: event.currentTarget.checked })} />
        第二步核对第一步的产物
      </label>
      {promptFields.map(({ key, label }) => {
        const prompt = draft.prompts[key];
        return <div key={key}>
          <label>
            <input type="checkbox" checked={prompt !== null}
              onChange={event => edit({
                prompts: { ...draft.prompts, [key]: event.currentTarget.checked ? "" : null },
              })} />
            自定义{label}
          </label>
          {prompt !== null && <label style={{ display: "block" }}>
            {label}
            <textarea value={prompt} required maxLength={maxPromptLength} rows={3}
              autoComplete="off" spellCheck={false} style={fieldStyle}
              onChange={event => edit({
                prompts: { ...draft.prompts, [key]: event.currentTarget.value },
              })} />
          </label>}
        </div>;
      })}
      <div>
        <button className="btn small" type="button" disabled={!canShowJson} onClick={showJson}>
          查看草稿 JSON
        </button>
      </div>
      <div role="status">
        {missingNames.length > 0 && (
          <div>请填写{missingNames.map(({ label }) => label).join("、")}。</div>
        )}
        {invalidPrompts.length > 0 && (
          <div>{invalidPrompts.map(({ label }) => label).join("、")}须填写非空白内容，最多 {maxPromptLength} 个字符。</div>
        )}
        {draft.handoff && <div>第二步依赖第一步的产物，草稿会自动添加引用。</div>}
        {result && ("error" in result ? result.error : "草稿 JSON 已就绪。")}
      </div>
      {json !== undefined && <label>
        草稿 JSON（只读）
        <textarea value={json} readOnly rows={10} wrap="soft" spellCheck={false}
          autoComplete="off" style={fieldStyle} />
      </label>}
    </section>
  </details>;
}
