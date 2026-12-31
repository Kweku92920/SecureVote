import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Vote,
  Users,
  UserCheck,
  IdCard,
  BarChart3,
  FileText,
  Settings,
  LogOut,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Layers,
  MessageSquare,
  ShieldCheck,
} from "lucide-react";
import { useLanguage } from "../context/LanguageContext";
import { getRoleHomePath, hasAnyPermission } from "../lib/permissions";
import BrandLogo from "./BrandLogo";

const Sidebar = ({ isOpen, onClose, collapsed = false, onToggleCollapse, onLogout, user }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const roleType = user?.roleType;

  const sections = [
    {
      label: t("overview"),
      items: [
        { id: "dashboard", path: "/admin", label: t("dashboard"), icon: LayoutDashboard, permissions: ["dashboard:view"] },
        { id: "results", path: "/admin/results", label: t("liveResults"), icon: BarChart3, permissions: ["results:view", "results:export"] },
      ],
    },
    {
      label: t("management"),
      items: [
        { id: "elections", path: "/admin/elections", label: t("elections"), icon: Vote, permissions: ["elections:view"] },
        { id: "positions", path: "/admin/positions", label: "Positions", icon: Layers, permissions: ["positions:view"] },
        { id: "candidates", path: "/admin/candidates", label: t("candidates"), icon: Users, permissions: ["candidates:view"] },
        { id: "voters", path: "/admin/voters", label: t("voters"), icon: UserCheck, permissions: ["voters:view"] },
        { id: "cards", path: "/admin/cards", label: t("voterCards"), icon: IdCard, permissions: ["cards:view"] },
      ],
    },
    {
      label: "Settings",
      items: [
        { id: "audit", path: "/admin/audit-logs", label: t("auditLogs"), icon: FileText, permissions: ["audit:view"] },
        { id: "sms", path: "/admin/sms", label: "SMS Messaging", icon: MessageSquare, permissions: ["sms:view", "sms:broadcast", "sms:configure"] },
        { id: "roles", path: "/admin/roles", label: "Roles & Permissions", icon: ShieldCheck, permissions: ["roles:view", "roles:manage", "roles:grant"] },
        { id: "settings", path: "/admin/settings", label: "General Settings", icon: Settings, permissions: ["settings:view", "settings:manage", "admins:view", "danger:reset", "danger:purge"] },
      ],
    },
  ];

  const handleNavigate = (path) => {
    navigate(path);
    onClose?.();
  };

  return (
    <aside
      aria-label="Admin navigation"
      className={`fixed top-0 bottom-0 left-0 bg-[var(--sv-surface)] border-r border-[var(--sv-border)] flex flex-col h-[100dvh] z-50 transition-[width,transform] duration-200 ease-out lg:translate-x-0 lg:z-30 no-print shadow-[4px_0_24px_-12px_rgba(79,70,229,0.08)] ${
        collapsed ? "lg:w-[72px]" : "lg:w-64"
      } w-64 max-w-[85vw] ${isOpen ? "translate-x-0" : "-translate-x-full"}`}
    >
      {/* Brand header */}
      <div
        className={`h-15 flex items-center border-b border-[var(--sv-border)] shrink-0 ${
          collapsed ? "lg:justify-center px-3 lg:px-0" : "justify-between px-4"
        }`}
      >
        <button
          type="button"
          onClick={() => handleNavigate(getRoleHomePath(user || roleType))}
          className="flex items-center gap-2.5 min-w-0 rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--sv-surface)]"
          title="SecureVote Admin"
        >
          <BrandLogo size="sm" />
          <span
            className={`text-[15.5px] font-extrabold tracking-[-0.025em] text-[var(--sv-text)] whitespace-nowrap ${
              collapsed ? "lg:hidden" : ""
            }`}
          >
            SecureVote
          </span>
        </button>

        <button
          type="button"
          onClick={onClose}
          className="lg:hidden h-8 w-8 inline-flex items-center justify-center rounded-[10px] text-[var(--sv-text-muted)] hover:bg-[var(--sv-surface-subtle)] hover:text-[var(--sv-text)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] shrink-0"
          aria-label="Close navigation menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation groups with active gradient pill */}
      <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
        {sections.map((section) => {
          const visibleItems = section.items.filter((item) => hasAnyPermission(user, item.permissions));
          if (!visibleItems.length) return null;
          return (
            <div key={section.label} className="space-y-1">
              {!collapsed && (
                <p className="px-3 pb-1.5 text-[11px] font-bold text-[var(--sv-text-muted)] select-none">
                  {section.label}
                </p>
              )}
              {visibleItems.map((item) => {
                const Icon = item.icon;
                const isActive = location.pathname === item.path;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={collapsed ? item.label : undefined}
                    onClick={() => handleNavigate(item.path)}
                    aria-current={isActive ? "page" : undefined}
                    className={`w-full flex items-center rounded-[12px] text-[13.5px] transition-all duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--sv-surface)] ${
                      collapsed
                        ? "lg:justify-center lg:px-0 px-3 h-10 gap-2.5"
                        : "px-3 h-10 gap-2.5"
                    } ${
                      isActive
                        ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white font-bold shadow-[0_8px_18px_-8px_rgba(79,70,229,0.55)]"
                        : "text-[var(--sv-text-secondary)] font-semibold hover:bg-[var(--sv-surface-subtle)] hover:text-[var(--sv-text)]"
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? "text-white" : "text-[var(--sv-text-muted)]"
                      }`}
                      aria-hidden="true"
                    />
                    <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>{item.label}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Footer actions */}
      <div className="p-3 border-t border-[var(--sv-border)] space-y-1 shrink-0">
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? t("expandSidebar") : t("collapseSidebar")}
            aria-label={collapsed ? t("expandSidebar") : t("collapseSidebar")}
            className={`hidden lg:flex w-full items-center h-9.5 rounded-[12px] text-[13px] font-semibold text-[var(--sv-text-muted)] hover:bg-[var(--sv-surface-subtle)] hover:text-[var(--sv-text)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] ${
              collapsed ? "justify-center px-0" : "px-3 gap-2.5"
            }`}
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <>
                <PanelLeftClose className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{t("collapse")}</span>
              </>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onLogout}
          title={collapsed ? t("signOut") : undefined}
          className={`w-full flex items-center h-9.5 rounded-[12px] text-[13.5px] font-semibold text-[var(--sv-text-secondary)] hover:bg-[var(--sv-danger-soft)] hover:text-[var(--sv-danger-text)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 ${
            collapsed ? "lg:justify-center lg:px-0 px-3 gap-2.5" : "px-3 gap-2.5"
          }`}
        >
          <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>{t("signOut")}</span>
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
