import { useCallback, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import VoterLoginPage from "./pages/VoterLoginPage";
import AdminLoginPage from "./pages/AdminLoginPage";
import AdminDashboard from "./pages/AdminDashboard";
import ElectionsManagement from "./pages/ElectionsManagement";
import CandidatesManagement from "./pages/CandidatesManagement";
import AuditLogs from "./pages/AuditLogs";
import VoterManagement from "./pages/VoterManagement";
import VoterDashboard from "./pages/VoterDashboard";
import Results from "./pages/Results";
import LiveBroadcastDashboard from "./pages/LiveBroadcastDashboard";
import Settings from "./pages/Settings";
import VoterCardsRoute from "./pages/VoterCardsRoute";
import AdminLayout from "./layouts/AdminLayout";
import { ConfirmProvider } from "./context/ConfirmContext";
import { LanguageProvider } from "./context/LanguageContext";
import { ThemeProvider } from "./context/ThemeContext";
import {
  getAuthToken,
  logoutSession,
  releaseSessionKeepalive,
  setAuthToken,
  setUnauthorizedHandler,
} from "./lib/api";
import { getRoleHomePath, hasPermission } from "./lib/permissions";

const AppRoutes = () => {
  const [user, setUser] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    // Purge any legacy client-side stored user objects so sessions remain strictly in memory.
    try {
      localStorage.removeItem("securevote_user");
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    const handlePageHide = (event) => {
      if (!event.persisted) {
        releaseSessionKeepalive();
      }
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [user]);

  const handleVoterLogout = useCallback(async () => {
    await logoutSession();
    setUser(null);
    navigate("/login/voter");
  }, [navigate]);

  const handleAdminLogout = useCallback(async () => {
    await logoutSession();
    setUser(null);
    navigate("/login/admin");
  }, [navigate]);

  useEffect(() => {
    setUnauthorizedHandler((code) => {
      setAuthToken(null);
      if (code === "VOTER_AUTH_REQUIRED") {
        setUser((current) => (current?.role === "voter" ? null : current));
        navigate("/login/voter");
        return;
      }
      setUser((current) => (current?.role === "admin" ? null : current));
      navigate("/login/admin");
    });
    return () => setUnauthorizedHandler(null);
  }, [navigate]);

  const requireAdmin = (element, permission) => {
    if (user?.role !== "admin" || !getAuthToken()) {
      return <Navigate to="/login/admin" replace />;
    }
    if (permission && !hasPermission(user.roleType, permission)) {
      return <Navigate to={getRoleHomePath(user.roleType)} replace />;
    }
    return (
      <AdminLayout user={user} onLogout={handleAdminLogout}>
        {element}
      </AdminLayout>
    );
  };

  const requireAdminBare = (element, permission) => {
    if (user?.role !== "admin" || !getAuthToken()) {
      return <Navigate to="/login/admin" replace />;
    }
    if (permission && !hasPermission(user.roleType, permission)) {
      return <Navigate to={getRoleHomePath(user.roleType)} replace />;
    }
    return element;
  };

  const requireVoter = (element) =>
    user?.role === "voter" && getAuthToken() ? element : <Navigate to="/login/voter" replace />;

  return (
    <>
      <Routes>
        <Route path="/" element={<Navigate to="/login/voter" replace />} />
        {/* Voter login routes (separate from Admin) */}
        <Route path="/login" element={<VoterLoginPage onLogin={setUser} />} />
        <Route path="/login/voter" element={<VoterLoginPage onLogin={setUser} />} />
        {/* Admin login route (separate from Voter) */}
        <Route path="/login/admin" element={<AdminLoginPage onLogin={setUser} />} />
        {/* Full-screen Broadcast Live Results (no sidebar/header clutter) */}
        <Route
          path="/admin/results/live"
          element={requireAdminBare(<LiveBroadcastDashboard />, "results:view")}
        />
        {/* Admin console routes with strict role permissions */}
        <Route
          path="/admin"
          element={requireAdmin(<AdminDashboard user={user} />, "dashboard:view")}
        />
        <Route
          path="/admin/elections"
          element={requireAdmin(<ElectionsManagement user={user} />, "elections:manage")}
        />
        <Route
          path="/admin/candidates"
          element={requireAdmin(<CandidatesManagement user={user} />, "candidates:manage")}
        />
        <Route
          path="/admin/audit-logs"
          element={requireAdmin(<AuditLogs />, "audit:view")}
        />
        <Route
          path="/admin/voters"
          element={requireAdmin(<VoterManagement user={user} />, "voters:manage")}
        />
        <Route
          path="/admin/cards"
          element={requireAdmin(<VoterCardsRoute />, "cards:view")}
        />
        <Route
          path="/admin/results"
          element={requireAdmin(<Results />, "results:view")}
        />
        <Route
          path="/admin/settings"
          element={requireAdmin(<Settings user={user} />, "settings:manage")}
        />
        {/* Voter portal route */}
        <Route path="/voter" element={requireVoter(<VoterDashboard user={user} onLogout={handleVoterLogout} />)} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ToastContainer
        position="top-right"
        autoClose={2800}
        newestOnTop
        hideProgressBar
        closeOnClick
        pauseOnHover
        limit={3}
      />
    </>
  );
};

function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <LanguageProvider>
          <ConfirmProvider>
            <AppRoutes />
          </ConfirmProvider>
        </LanguageProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}

export default App;
