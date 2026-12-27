import React, { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import Header from "../components/Header";
import { useLanguage } from "../context/LanguageContext";

const titleKeyByPath = {
  "/admin": "dashboard",
  "/admin/elections": "elections",
  "/admin/candidates": "candidates",
  "/admin/voters": "voters",
  "/admin/cards": "voterCards",
  "/admin/results": "liveResults",
  "/admin/audit-logs": "auditLogs",
  "/admin/settings": "settings",
};

const directTitleByPath = {
  "/admin/positions": "Positions",
  "/admin/sms": "SMS Messaging",
  "/admin/roles": "Roles & Permissions",
};

const AdminLayout = ({ children, onLogout, user }) => {
  const location = useLocation();
  const { t } = useLanguage();
  const title =
    directTitleByPath[location.pathname] ||
    t(titleKeyByPath[location.pathname] || "dashboard");
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setIsSidebarOpen(false);
  }, [location.pathname]);

  return (
    <div className="min-h-[100dvh] bg-[var(--sv-bg)] text-[var(--sv-text)] flex overflow-x-clip">
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((c) => !c)}
        onLogout={onLogout}
        user={user}
      />

      {isSidebarOpen && (
        <div
          onClick={() => setIsSidebarOpen(false)}
          className="lg:hidden fixed inset-0 bg-indigo-950/40 z-40 backdrop-blur-[2px] sv-animate-fade no-print"
          aria-hidden="true"
        />
      )}

      <div
        className={`flex-1 min-w-0 pt-15 flex flex-col transition-[padding] duration-200 ease-out print:pt-0 print:pl-0 ${
          collapsed ? "lg:pl-[72px]" : "lg:pl-64"
        }`}
      >
        <Header
          title={title}
          user={user}
          collapsed={collapsed}
          onLogout={onLogout}
          onMenuToggle={() => setIsSidebarOpen((open) => !open)}
        />

        <main className="px-3.5 py-4 sm:px-6 sm:py-6 lg:px-8 space-y-5 sm:space-y-6 max-w-[1380px] w-full mx-auto flex-1 min-w-0 print:p-0 print:max-w-none">
          {children}
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;