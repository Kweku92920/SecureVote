import React, { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import Header from "../components/Header";

const titleByPath = {
  "/admin": "Dashboard",
  "/admin/elections": "Elections",
  "/admin/candidates": "Candidates",
  "/admin/voters": "Voters",
  "/admin/cards": "Voter Cards",
  "/admin/results": "Live Results",
  "/admin/audit-logs": "Audit Logs",
  "/admin/settings": "Settings",
};

const AdminLayout = ({ children, onLogout, user }) => {
  const location = useLocation();
  const title = titleByPath[location.pathname] || "Dashboard";
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setIsSidebarOpen(false);
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-[var(--sv-bg)] text-[var(--sv-text)] flex overflow-x-hidden">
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
        className={`flex-1 min-w-0 pt-15 flex flex-col transition-[padding] duration-200 ease-out ${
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

        <main className="px-4 py-6 sm:px-6 lg:px-8 space-y-6 max-w-[1380px] w-full mx-auto flex-1">
          {children}
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;