import { useCallback, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import VoterLoginPage from "./pages/VoterLoginPage";
import AdminLoginPage from "./pages/AdminLoginPage";
import AdminDashboard from "./pages/AdminDashboard";
import ElectionsManagement from "./pages/ElectionsManagement";
import PositionsManagement from "./pages/PositionsManagement";
import CandidatesManagement from "./pages/CandidatesManagement";
import AuditLogs from "./pages/AuditLogs";
import VoterManagement from "./pages/VoterManagement";
import VoterDashboard from "./pages/VoterDashboard";
import Results from "./pages/Results";
import LiveBroadcastDashboard from "./pages/LiveBroadcastDashboard";
import Settings from "./pages/Settings";
import SmsManagement from "./pages/SmsManagement";
import VoterCardsRoute from "./pages/VoterCardsRoute";
import AdminLayout from "./layouts/AdminLayout";
import { ConfirmProvider } from "./context/ConfirmContext";
import { LanguageProvider } from "./context/LanguageContext";
import { ThemeProvider } from "./context/ThemeContext";
import { api, setAuthToken, setUnauthorizedHandler } from "./lib/api";
import { getRoleHomePath, hasPermission } from "./lib/permissions";

const storedUser = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem("securevote_user"));
    // Never restore admin identity from localStorage; admin sessions are verified server-side.
    if (parsed?.role === "admin") {
      localStorage.removeItem("securevote_user");
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

const SessionCheckScreen = () => (
  <div className="min-h-[100dvh] bg-[var(--sv-bg)] text-[var(--sv-text)] flex items-center justify-center p-6">
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="w-9 h-9 rounded-full border-2 border-indigo-500/25 border-t-indigo-600 animate-spin" />
      <p className="text-[13.5px] font-semibold text-[var(--sv-text-muted)]">Verifying session...</p>
    </div>
  </div>
);

const AppRoutes = () => {
  const [user, setUser] = useState(storedUser);
  const [authReady, setAuthReady] = useState(() => Boolean(storedUser()?.role === "voter"));
  const navigate = useNavigate();

  useEffect(() => {
    if (user?.role === "voter") {
      localStorage.setItem("securevote_user", JSON.stringify(user));
    } else if (!user) {
      localStorage.removeItem("securevote_user");
    } else if (user?.role === "admin") {
      localStorage.removeItem("securevote_user");
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    if (authReady) return undefined;

    api
      .get("/auth/admin/me", { skipAuthRedirect: true })
      .then((data) => {
        if (!active) return;
        if (data?.user?.role === "admin") {
          setUser((current) => current || data.user);
        }
      })
      .catch(() => {
        // No active cookie session; leave user unauthenticated.
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });

    return () => {
      active = false;
    };
  }, [authReady]);

  const handleVoterLogout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    navigate("/login/voter");
  }, [navigate]);

  const handleAdminLogout = useCallback(async () => {
    try {
      await api.post("/auth/admin/logout", {}, { skipAuthRedirect: true });
    } catch {
      // Clear local state even if network logout fails.
    }
    setAuthToken(null);
    setUser(null);
    navigate("/login/admin", { replace: true });
  }, [navigate]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setUser((current) => {
        if (current?.role === "admin") {
          navigate("/login/admin", { replace: true });
          return null;
        }
        return current;
      });
    });
    return () => setUnauthorizedHandler(null);
  }, [navigate]);

  const requireAdmin = (element, permission) => {
    if (!authReady) return <SessionCheckScreen />;
    if (user?.role !== "admin") {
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
    if (!authReady) return <SessionCheckScreen />;
    if (user?.role !== "admin") {
      return <Navigate to="/login/admin" replace />;
    }
    if (permission && !hasPermission(user.roleType, permission)) {
      return <Navigate to={getRoleHomePath(user.roleType)} replace />;
    }
    return element;
  };

  const requireVoter = (element) =>
    user?.role === "voter" ? element : <Navigate to="/login/voter" replace />;

  const handleAdminLogin = useCallback((loggedInUser) => {
    setUser(loggedInUser);
    setAuthReady(true);
  }, []);

  return (
    <>
      <Routes>
        <Route path="/" element={<Navigate to="/login/voter" replace />} />
        {/* Voter login routes (separate from Admin) */}
        <Route path="/login" element={<VoterLoginPage onLogin={setUser} />} />
        <Route path="/login/voter" element={<VoterLoginPage onLogin={setUser} />} />
        {/* Admin login route (separate from Voter) */}
        <Route
          path="/login/admin"
          element={
            !authReady ? (
              <SessionCheckScreen />
            ) : user?.role === "admin" ? (
              <Navigate to={getRoleHomePath(user.roleType)} replace />
            ) : (
              <AdminLoginPage onLogin={handleAdminLogin} />
            )
          }
        />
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
          path="/admin/positions"
          element={requireAdmin(<PositionsManagement user={user} />, "elections:manage")}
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
          path="/admin/sms"
          element={requireAdmin(<SmsManagement user={user} />, "sms:broadcast")}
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
