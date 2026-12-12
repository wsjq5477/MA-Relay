import { useId, useState } from "react";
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

const followUpDecision = {
  id: "follow-up-decision",
  name: "调用时的材料判定",
  choices: ["材料齐全", "材料待补充"],
} as const;

const maxNameLength = 160;
const maxPromptLength = 4096;
const fieldStyle = {
  boxSizing: "border-box",
  inlineSize: "100%",
  minInlineSize: 0,
} as const;

type NameKey = (typeof nameFields)[number]["key"];
const issueGroups: { label: string; keys: NameKey[] }[] = [
  { label: "工作流设置", keys: ["workflow", "owner"] },
  { label: "第 1 步", keys: ["first"] },
  { label: "第 2 步", keys: ["second"] },
];

type RoleBinding = "invoker" | "team";
type PromptKey = (typeof promptFields)[number]["key"];
type CustomPrompt = { text: string; handoff: boolean | null; clearedText: string };

type Draft = {
  names: Record<NameKey, string>;
  prompts: Record<PromptKey, CustomPrompt | null>;
  binding: RoleBinding;
  reviewer: { name: string; binding: RoleBinding | "" } | null;
  handoff: boolean;
  secondStepCondition: "" | (typeof followUpDecision.choices)[number];
};
export type DraftResult =
  | { json: string; preview: ReturnType<typeof previewWorkflowRecipe> }
  | { error: string };

export default function WorkflowDraftBuilder({ result, onResultChange }: {
  result: DraftResult | null;
  onResultChange: (result: DraftResult | null) => void;
}) {
  const draftId = useId();
  const [draft, setDraft] = useState<Draft>({
    names: { workflow: "", owner: "", first: "", second: "" },
    prompts: { first: null, second: null },
    binding: "invoker",
    reviewer: null,
    handoff: false,
    secondStepCondition: "",
  });
  const { reviewer } = draft;
  const missingNames = nameFields.filter(({ key }) => !draft.names[key].trim());
  const invalidPrompts = promptFields.filter(({ key }) => {
    const text = draft.prompts[key]?.text;
    return text !== undefined && (!text.trim() || text.length > maxPromptLength);
  });
  const promptsNeedingReview = promptFields.filter(({ key }) => {
    const prompt = draft.prompts[key];
    return prompt !== null && prompt.handoff !== null && prompt.handoff !== draft.handoff
      && Boolean(prompt.text.trim());
  });
  const issues = [
    ...missingNames.map(({ key, label }) => ({
      key, target: `${draftId}-name-${key}`, label: `填写${label}`,
    })),
    ...invalidPrompts.map(({ key, label }) => ({
      key, target: `${draftId}-prompt-${key}`, label: `填写${label}（非空白，最多 ${maxPromptLength} 个字符）`,
    })),
    ...promptsNeedingReview.map(({ key, label }) => ({
      key, target: `${draftId}-prompt-${key}`, label: `核对${label}的交接方式`,
    })),
  ];
  if (reviewer) {
    if (!reviewer.name.trim() || reviewer.name.length > maxNameLength) {
      issues.push({
        key: "second", target: `${draftId}-name-reviewer`,
        label: `填写核对角色名称（非空白，最多 ${maxNameLength} 个字符）`,
      });
    }
    if (!reviewer.binding) {
      issues.push({
        key: "second", target: `${draftId}-reviewer-binding`, label: "选择核对角色绑定",
      });
    }
  }
  const canShowJson = issues.length === 0;
  const json = result && "json" in result ? result.json : undefined;

  function edit(update: Partial<Draft>) {
    setDraft(current => ({ ...current, ...update }));
    onResultChange(null);
  }

  function editPrompt(key: PromptKey, prompt: CustomPrompt | null) {
    edit({ prompts: { ...draft.prompts, [key]: prompt } });
  }

  function showJson() {
    if (!canShowJson) return;

    const { names, prompts, binding, handoff, secondStepCondition } = draft;
    const owner = "owner";
    const reviewerRole = "reviewer";
    const firstStep = "prepare";
    const source = JSON.stringify({
      schemaVersion: 1,
      id: "workflow-draft",
      name: names.workflow.trim(),
      version: "1.0.0",
      inputs: secondStepCondition ? [followUpDecision] : [],
      roles: [
        { id: owner, name: names.owner.trim(), binding },
        ...(reviewer ? [{ id: reviewerRole, name: reviewer.name.trim(), binding: reviewer.binding }] : []),
      ],
      steps: [
        {
          id: firstStep,
          name: names.first.trim(),
          role: owner,
          prompt: prompts.first?.text ?? (handoff ? "整理已有材料，形成供核对的产物。" : "整理已有材料的要点。"),
          output: handoff ? "artifact" : "text",
        },
        {
          id: "follow-up",
          name: names.second.trim(),
          role: reviewer ? reviewerRole : owner,
          prompt: prompts.second?.text ?? (handoff ? "核对前一步的产物并记录结果。" : "概括已整理的要点。"),
          ...(handoff
            ? { output: "artifact-check", artifactSource: firstStep }
            : { output: "text" }),
          ...(secondStepCondition
            ? { when: { input: followUpDecision.id, equals: secondStepCondition } }
            : {}),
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
        <input id={`${draftId}-name-${key}`} type="text" value={draft.names[key]} required maxLength={maxNameLength}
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
        <select value={draft.binding} style={fieldStyle} aria-describedby={`${draftId}-binding-note`}
          onChange={event => edit({
            binding: event.currentTarget.value === "team" ? "team" : "invoker",
          })}>
          <option value="invoker">调用方</option>
          <option value="team">小队</option>
        </select>
      </label>
      <label>
        <input type="checkbox" checked={reviewer !== null}
          onChange={event => edit({
            reviewer: event.currentTarget.checked ? { name: "", binding: "" } : null,
          })} />
        为第二步使用核对角色
      </label>
      {reviewer && <>
        <label>
          核对角色名称
          <input id={`${draftId}-name-reviewer`} type="text" value={reviewer.name} required
            maxLength={maxNameLength} autoComplete="off" style={fieldStyle}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault();
            }}
            onChange={event => edit({ reviewer: { ...reviewer, name: event.currentTarget.value } })} />
        </label>
        <label>
          核对角色绑定
          <select id={`${draftId}-reviewer-binding`} value={reviewer.binding} required style={fieldStyle}
            onChange={event => {
              const value = event.currentTarget.value;
              edit({ reviewer: { ...reviewer, binding: value === "invoker" || value === "team" ? value : "" } });
            }}>
            <option value="">请选择</option>
            <option value="invoker">调用方</option>
            <option value="team">小队</option>
          </select>
        </label>
      </>}
      <label>
        <input type="checkbox" checked={draft.handoff}
          onChange={event => edit({ handoff: event.currentTarget.checked })} />
        第二步核对第一步的产物
      </label>
      <label>
        第二步条件
        <select value={draft.secondStepCondition} style={fieldStyle}
          aria-describedby={`${draftId}-condition-note`}
          onChange={event => {
            const value = event.currentTarget.value;
            edit({ secondStepCondition: followUpDecision.choices.find(choice => choice === value) ?? "" });
          }}>
          <option value="">无条件</option>
          {followUpDecision.choices.map(choice => (
            <option key={choice} value={choice}>{choice}</option>
          ))}
        </select>
      </label>
      <p id={`${draftId}-condition-note`}>由调用方在运行前选择「{followUpDecision.name}」输入选项。这不是第一步的输出。</p>
      {promptFields.map(({ key, label }) => {
        const prompt = draft.prompts[key];
        const promptId = `${draftId}-prompt-${key}`;
        const needsReview = promptsNeedingReview.some(field => field.key === key);
        return <div key={key}>
          <label>
            <input id={`${promptId}-custom`} type="checkbox" checked={prompt !== null}
              onChange={event => editPrompt(
                key,
                event.currentTarget.checked ? { text: "", handoff: null, clearedText: "" } : null,
              )} />
            自定义{label}
          </label>
          {prompt !== null && <label style={{ display: "block" }}>
            {label}
            <textarea id={promptId} value={prompt.text} required maxLength={maxPromptLength} rows={3}
              aria-describedby={needsReview ? `${promptId}-handoff-note` : undefined}
              autoComplete="off" spellCheck={false} style={fieldStyle}
              onChange={event => {
                const text = event.currentTarget.value;
                const hasText = Boolean(text.trim());
                editPrompt(key, {
                  text,
                  handoff: prompt.handoff ?? (hasText ? draft.handoff : null),
                  clearedText: hasText ? "" : (prompt.text.trim() ? prompt.text : prompt.clearedText),
                });
              }} />
          </label>}
          {prompt?.clearedText && <button type="button" onClick={() => {
            editPrompt(key, { ...prompt, text: prompt.clearedText, clearedText: "" });
            document.getElementById(promptId)?.focus();
          }}>撤销清空{label}</button>}
          {needsReview && prompt !== null && <div>
            <p id={`${promptId}-handoff-note`}>
              交接方式已切换为{draft.handoff ? "产物交接" : "纯文本"}。请核对此提示词。
            </p>
            <button type="button" aria-label={`确认保留${label}`} onClick={() => {
              editPrompt(key, { ...prompt, handoff: draft.handoff });
              document.getElementById(promptId)?.focus();
            }}>确认保留</button>
            <button type="button" aria-label={`恢复默认提示词（${label}）`} onClick={() => {
              editPrompt(key, null);
              document.getElementById(`${promptId}-custom`)?.focus();
            }}>恢复默认提示词</button>
          </div>}
        </div>;
      })}
      {issues.length > 0 && <ul aria-label="草稿待处理项">
        {issueGroups.map(({ label, keys }) => {
          const group = issues.filter(issue => keys.includes(issue.key));
          if (group.length === 0) return null;
          return <li key={label}>
            <span>{label}</span>
            <ul>
              {group.map(issue => <li key={issue.label}>
                <button type="button" onClick={() => document.getElementById(issue.target)?.focus()}>
                  {issue.label}
                </button>
              </li>)}
            </ul>
          </li>;
        })}
      </ul>}
      <ul aria-label="草稿交接核对" aria-live="polite">
        <li>{json === undefined ? "当前草稿" : "草稿 JSON"} · {reviewer
          ? "第 1 步使用负责人角色；第 2 步使用核对角色。"
          : "两步共用负责人角色。"}</li>
        <li id={`${draftId}-binding-note`}>
          {draft.binding === "invoker"
            ? "沿用调用方 · 由发起调用的 Agent 承担负责人角色。"
            : "待绑定小队成员 · 接手小队须先指定负责人，才能运行工作流。"}
        </li>
        {reviewer && <li>核对角色绑定 · {
          reviewer.binding === "team" ? "小队" : reviewer.binding === "invoker" ? "调用方" : "待选择"
        }。</li>}
        <li>{draft.handoff
          ? "已声明产物交接 · 第 2 步引用第 1 步的产物进行核对。"
          : "缺少产物交接 · 两步仅输出文本。需要交接时，可启用产物核对。"}</li>
      </ul>
      <div>
        <button className="btn small" type="button" disabled={!canShowJson} onClick={showJson}>
          查看草稿 JSON
        </button>
      </div>
      <div role="status">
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
