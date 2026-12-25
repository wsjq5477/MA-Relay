import { useEffect, useRef, type ReactNode } from "react";
import { ArrowLeft, Workflow, Settings2, RefreshCw, Minus, Square, X, Sun, Moon, ChevronRight } from "lucide-react";
import type { Preferences } from "./types";
import "./product-shell.css";

export const pages = [
  { id: "machines", label: "Agents" },
  { id: "relations", label: "协作" },
  { id: "settings", label: "设置" },
  { id: "home", label: "任务工作台" },
  { id: "board", label: "执行审计" },
  { id: "conversations", label: "会话审计" },
  { id: "teams", label: "小队设置" },
] as const;
export type Page = (typeof pages)[number]["id"];

export default function AppShell({ page, onPage, preferences, preferencesFailed, onlineCount, loading, error, connectionError, counts, onTheme, onRefresh, onWindow, children }: {
  page: Page; onPage: (page: Page) => void; preferences: Preferences | null; preferencesFailed: boolean;
  onlineCount: number; loading: boolean; error: { message: string; lastSuccessAt: number | null } | null;
  connectionError?: string; counts: Partial<Record<Page, number>>; onTheme: () => void;
  onRefresh: () => void; onWindow: (action: "minimize" | "maximize" | "close") => void; children: ReactNode;
}) {
  const contentRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{contentRef.current?.scrollTo(0,0);},[page]);
  const lastRead=error?.lastSuccessAt == null ? null : new Date(error.lastSuccessAt);
  const connecting=loading && !lastRead;
  const syncStatus=lastRead ? "同步中断，显示上次读取结果" : connecting ? "正在同步" : error ? connectionError || "后台读取失败" : `自动同步 · ${onlineCount} 台机器在线`;
  const version=preferences?.version ? `v${preferences.version}` : preferences || preferencesFailed ? "版本未读取" : "版本读取中";
  const secondary=page!=="machines" && page!=="relations" && page!=="settings";
  return <div className="app-shell workbench product-shell">
    <header className="titlebar product-titlebar" aria-label="AgentBridge">
      <div className="product-brand" title={`AgentBridge ${version}`}><Workflow size={18} strokeWidth={2.2}/><span>AgentBridge</span></div>
      <nav className="product-nav" aria-label="主导航">
        {(["machines","relations"] as const).map(id=>{
          const label=pages.find(p=>p.id===id)!.label;
          return <button key={id} aria-current={page===id?"page":undefined} onClick={()=>onPage(id)}>{label}</button>;
        })}
      </nav>
      <div className="product-title-actions">
        <span className={"product-sync "+(error?"has-error":connecting?"is-loading":"")} role="status" aria-label={syncStatus} title={syncStatus}><i aria-hidden="true"/></span>
        <button className="icon-btn" title="刷新数据" aria-label="刷新数据" disabled={loading} onClick={onRefresh}><RefreshCw size={15}/></button>
        <button className="icon-btn product-settings" title="设置" aria-label="设置" aria-current={page==="settings"?"page":undefined} onClick={()=>onPage("settings")}><Settings2 size={16}/></button>
        <div className="window-controls">
          <button aria-label="最小化" onClick={()=>onWindow("minimize")}><Minus size={14}/></button>
          <button aria-label="最大化" onClick={()=>onWindow("maximize")}><Square size={11}/></button>
          <button className="close" aria-label="关闭窗口" onClick={()=>onWindow("close")}><X size={15}/></button>
        </div>
      </div>
    </header>
    <main className={"main page-"+page} id="workspace-main">
      <div ref={contentRef} className="content">
        {error && <div className="error-banner" role="alert"><span>{lastRead ? <>机器、Agent 与任务状态均为上次读取结果，当前状态未知。上次成功读取于 <time dateTime={lastRead.toISOString()}>{lastRead.toLocaleString()}</time>。</> : "尚未成功读取后台数据。"}{" "}{error.message}</span><button className="btn small" disabled={loading} onClick={onRefresh}>{loading?"正在连接":"重新连接"}</button></div>}
        {secondary && <button className="product-back" onClick={()=>onPage("settings")}><ArrowLeft size={13}/> 返回设置</button>}
        {page==="settings" && <section className="product-secondary-tools" aria-label="更多工具">
          <div className="product-secondary-header"><strong>更多工具</strong><span>{version}</span><button className="icon-btn" title="切换深浅主题" aria-label="切换深浅主题" disabled={!preferences} onClick={onTheme}><Sun className="theme-dark-icon" size={15}/><Moon className="theme-light-icon" size={15}/></button></div>
          <div className="product-secondary-links">
            {(["home","board","conversations","teams"] as const).map(id=><button key={id} aria-label={pages.find(p=>p.id===id)!.label} onClick={()=>onPage(id)}>{pages.find(p=>p.id===id)!.label}{id==="home"&&!!counts.home&&<small title={lastRead?"上次读取时的未终态任务数":"未终态任务数"}>{counts.home}</small>}<ChevronRight size={13}/></button>)}
          </div>
        </section>}
        {children}
      </div>
    </main>
  </div>;
}
