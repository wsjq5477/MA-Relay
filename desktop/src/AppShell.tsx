import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Monitor,
  GitBranch,
  MessageSquare,
  LayoutGrid,
  Settings2,
  RefreshCw,
  Minus,
  Square,
  X,
  Moon,
  Sun,
  PanelLeftClose,
  PanelLeftOpen,
  Workflow,
  Users,
} from "lucide-react";
import type { Preferences } from "./types";

export const pages = [
  {
    id: "machines",
    label: "接入配置",
    icon: Monitor,
  },
  {
    id: "relations",
    label: "关系与授权",
    icon: GitBranch,
  },
  {
    id: "teams",
    label: "小队设置",
    icon: Users,
  },
  {
    id: "board",
    label: "执行审计",
    icon: LayoutGrid,
  },
  {
    id: "conversations",
    label: "会话审计",
    icon: MessageSquare,
  },
  {
    id: "settings",
    label: "设置",
    icon: Settings2,
  },
] as const;
export type Page = (typeof pages)[number]["id"];

export default function AppShell({
  page,
  onPage,
  preferences,
  preferencesFailed,
  onlineCount,
  loading,
  error,
  connectionError,
  counts,
  onTheme,
  onRefresh,
  onWindow,
  children,
}: {
  page: Page;
  onPage: (page: Page) => void;
  preferences: Preferences | null;
  preferencesFailed: boolean;
  onlineCount: number;
  loading: boolean;
  error: { message: string; lastSuccessAt: number | null } | null;
  connectionError?: string;
  counts: Partial<Record<Page, number>>;
  onTheme: () => void;
  onRefresh: () => void;
  onWindow: (action: "minimize" | "maximize" | "close") => void;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("agentbridge.ui.sidebar") === "collapsed";
    } catch {
      return false;
    }
  });
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => { contentRef.current?.scrollTo(0, 0); }, [page]);
  const lastSuccessAt = error?.lastSuccessAt ?? null;
  const lastRead = lastSuccessAt === null ? null : new Date(lastSuccessAt);
  const connecting = loading && !lastRead;
  const connectionStatus = lastRead
    ? "显示上次读取的数据"
    : connecting
      ? "正在连接后台"
      : error
        ? connectionError || "后台读取失败"
        : `${onlineCount} 台机器在线`;
  const syncStatus = lastRead
    ? "同步中断"
    : connecting
      ? "正在同步"
      : error
        ? "读取失败"
        : "自动同步";

  function navItem(id: Page) {
    const item = pages.find((entry) => entry.id === id)!;
    return (
      <button
        key={id}
        title={item.label}
        aria-label={item.label}
        aria-current={page === id ? "page" : undefined}
        className={"nav-item " + (page === id ? "active" : "")}
        onClick={() => onPage(id)}
      >
        <item.icon size={17} />
        <span>{item.label}</span>
        {id === "board" && !!counts[id] && (
          <b title={lastRead ? "上次读取时的运行任务数" : undefined}>{counts[id]}</b>
        )}
      </button>
    );
  }
  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(
        "agentbridge.ui.sidebar",
        next ? "collapsed" : "expanded",
      );
    } catch {
      /* Layout remains usable without storage. */
    }
  }
  return (
    <div
      className={
        "app-shell workbench" + (collapsed ? " sidebar-collapsed" : "")
      }
    >
      <header className="titlebar" aria-label="AgentBridge">
        <div className="window-controls">
          <button aria-label="最小化" onClick={() => onWindow("minimize")}>
            <Minus size={15} />
          </button>
          <button aria-label="最大化" onClick={() => onWindow("maximize")}>
            <Square size={12} />
          </button>
          <button
            className="close"
            aria-label="关闭窗口"
            onClick={() => onWindow("close")}
          >
            <X size={17} />
          </button>
        </div>
      </header>
      <aside id="workspace-sidebar" className="sidebar" aria-label="应用导航">
        <div className="brand">
          <div className="brand-mark">
            <Workflow size={22} />
          </div>
          <div className="brand-copy">
            <strong>AgentBridge</strong>
          </div>
        </div>
        <nav aria-label="主导航">
          <div className="nav-group" role="group" aria-label="连接">
            <p className="nav-label" aria-hidden="true">连接</p>
            {navItem("machines")}
            {navItem("relations")}
          </div>
          <div className="nav-group" role="group" aria-label="审计">
            <p className="nav-label" aria-hidden="true">审计</p>
            {navItem("board")}
            {navItem("conversations")}
          </div>
          <div className="nav-group nav-secondary">{navItem("teams")}</div>
        </nav>
        <div className="sidebar-bottom">
          {navItem("settings")}
          <div
            title={connectionStatus}
            className={
              "connection-dot " +
              (connecting ? "is-loading" : !error && onlineCount ? "online" : "")
            }
          >
            <i />
            <span>{connectionStatus}</span>
          </div>
          <div className="sidebar-meta">
            <span>
              {preferences?.version ? `v${preferences.version}` : preferences || preferencesFailed ? "版本未读取" : "版本读取中"}
            </span>
            <button
              className="icon-btn"
              title="切换深浅主题"
              aria-label="切换深浅主题"
              disabled={!preferences}
              onClick={onTheme}
            >
              <Sun className="theme-dark-icon" size={16} />
              <Moon className="theme-light-icon" size={16} />
            </button>
          </div>
        </div>
      </aside>
      <main className={"main page-" + page} id="workspace-main">
        <div className="topbar">
          <div className="topbar-location">
            <button
              className="icon-btn sidebar-toggle"
              title={collapsed ? "展开侧栏" : "收起侧栏"}
              aria-label={collapsed ? "展开侧栏" : "收起侧栏"}
              aria-expanded={!collapsed}
              aria-controls="workspace-sidebar"
              onClick={toggleSidebar}
            >
              {collapsed ? (
                <PanelLeftOpen size={18} />
              ) : (
                <PanelLeftClose size={18} />
              )}
            </button>
          </div>
          <div className="topbar-actions">
            <span
              className={
                "sync-status " +
                (connecting ? "is-loading" : error ? "has-error" : "")
              }
            >
              <i />
              {syncStatus}
            </span>
            <button
              className="icon-btn"
              title="刷新数据"
              aria-label="刷新数据"
              disabled={loading}
              onClick={onRefresh}
            >
              <RefreshCw size={16} />
            </button>
          </div>
        </div>
        <div ref={contentRef} className="content">
          {error && (
            <div className="error-banner" role="alert">
              <span>
                {lastRead ? (
                  <>
                    机器、Agent 与任务状态均为上次读取结果，当前状态未知。
                    上次成功读取于 <time dateTime={lastRead.toISOString()}>{lastRead.toLocaleString()}</time>。
                  </>
                ) : "尚未成功读取后台数据。"}{" "}
                {error.message}
              </span>
              <button className="btn small" disabled={loading} onClick={onRefresh}>
                {loading ? "正在连接" : "重新连接"}
              </button>
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
