import { useState } from "react";
import { previewWorkflowRecipe } from "./workflow-recipe-preview";

const outputNames = { text: "文本", commit: "Git 提交", artifact: "产物与 SHA-256", "artifact-check": "核对前序产物" } as const;
export default function WorkflowRecipePreview() {
  const [result, setResult] = useState<ReturnType<typeof previewWorkflowRecipe> | null>(null);
  const [invalid, setInvalid] = useState(false);
  return <details className="settings-local-inspection">
    <summary>预览工作流定义</summary>
    <section aria-label="工作流离线预览">
      <p>粘贴同事提供的工作流 JSON，查看步骤数、角色、输入形式和产物类型。不会保存原文，不会导入或执行工作流。</p>
      <label>粘贴工作流 JSON<textarea rows={2} value="" spellCheck={false} placeholder="按 Ctrl+V 粘贴"
        onChange={() => {}}
        onPaste={event => {
          event.preventDefault();
          try {
            setResult(previewWorkflowRecipe(event.clipboardData.getData("text/plain")));
            setInvalid(false);
          } catch {
            setResult(null); setInvalid(true);
          }
        }}/></label>
      {(result || invalid) && <button className="btn small" type="button" onClick={() => { setResult(null); setInvalid(false); }}>清空预览</button>}
      {invalid && <p role="status">无法预览：工作流格式不支持，或引用了未知的角色、输入或步骤。</p>}
      {result && <>
        <p role="status">已预览定义结构，未验证可运行性。</p>
        <dl>
          <dt>声明步骤</dt><dd>{result.stepCount}</dd>
          <dt>角色绑定</dt><dd>{result.roleBindings.map(role => role === "invoker" ? "调用方" : "小队").join("、") || "未声明"}</dd>
          <dt>输入形式</dt><dd>{result.inputChoiceCounts.map(count => count ? count + " 项选择" : "自由文本").join("、") || "未声明"}</dd>
          <dt>声明产物</dt><dd>{result.outputKinds.map(kind => outputNames[kind]).join("、") || "未声明"}</dd>
        </dl>
      </>}
    </section>
  </details>;
}
