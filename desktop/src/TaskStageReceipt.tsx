import { useEffect, useRef, useState } from "react";
type Span = { name: string; millis: number };
const names = ["接收到开始", "开始到终态", "接收到终态"];
export function stageDurationReceipt(spans: readonly Span[]): string | null {
  const valid = names.flatMap(name => {
    const [span, duplicate] = spans.filter(span => span.name === name);
    if (!span || duplicate || !Number.isSafeInteger(span.millis) || span.millis < 0) return [];
    return [span];
  });
  const observed = new Set(valid.map(span => span.name));
  if (!valid.length) return null;
  const unmeasured = names.filter(name => !observed.has(name));
  return [
    `已记录的阶段间隔（已观测 ${valid.length} 项，未测得 ${unmeasured.length} 项）`,
    ...valid.map(span => span.name + "：" + span.millis + " 毫秒"),
    ...(unmeasured.length ? ["未测得的间隔：" + unmeasured.join("、")] : []),
    "仅根据已记录事件计算，不代表实际运行或计费时长。记录可能不完整，无法确认端点属于同一次执行尝试。",
  ].join("\n");
}

export default function TaskStageReceipt({ text }: { text: string }) {
  const [feedback, setFeedback] = useState<{text:string; ok:boolean} | null>(null);
  const manual = useRef<HTMLTextAreaElement>(null);
  const [showText,setShowText]=useState(false);
  const focusManual=useRef(false);
  const latestText=useRef(text);
  latestText.current=text;
  useEffect(()=>{
    if (!showText || !focusManual.current) return;
    focusManual.current=false;
    manual.current?.focus();
    manual.current?.select();
  },[showText,feedback]);
  const attempt = useRef(0);
  const result = feedback?.text === text ? feedback : null;
  return <div className="task-stage-receipt">
    <button className="btn small" type="button" onClick={async event => {
      const el=event.currentTarget, n=++attempt.current;
      setFeedback(null);
      let ok=true;
      try { await navigator.clipboard.writeText(text); } catch { ok=false; }
      if (!el.isConnected || n!==attempt.current || latestText.current!==text) return;
      setFeedback({text,ok});
      if (!ok) {
        focusManual.current=document.activeElement===el;
        setShowText(true);
      }
    }}>复制阶段间隔</button>
    <button className="text-btn" type="button" aria-expanded={showText} onClick={()=>setShowText(!showText)}>查看可复制的阶段间隔</button>
    {showText && <textarea aria-label="阶段间隔摘要" readOnly rows={4} ref={manual} value={text}/>}
    {result && <p role="status">{result.ok ? "已复制阶段间隔。" : "剪贴板不可用，可以手动复制阶段间隔。"}</p>}
  </div>;
}
