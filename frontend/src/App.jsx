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
import RolesPermissions from "./pages/RolesPermissions";
import SmsManagement from "./pages/SmsManagement";
import VoterCardsRoute from "./pages/VoterCardsRoute";
import DeviceEnrollPage from "./pages/DeviceEnrollPage";
import AdminLayout from "./layouts/AdminLayout";
import { ConfirmProvider } from "./context/ConfirmContext";
import { LanguageProvider } from "./context/LanguageContext";
import { ThemeProvider } from "./context/ThemeContext";
import { api, setAuthToken, setUnauthorizedHandler } from "./lib/api";
import { getRoleHomePath, hasAnyPermission } from "./lib/permissions";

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
      .get("/auth/admin/session", { skipAuthRedirect: true })
      .then((data) => {
        if (!active) return;
        if (data?.authenticated && data?.user?.role === "admin") {
          setUser((current) => current || data.user);
        }
      })
      .catch(() => {
        // Unable to verify session; leave user unauthenticated.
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

  const refreshAdminUser = useCallback(async () => {
    try {
      const data = await api.get("/auth/admin/me", { skipAuthRedirect: true });
      if (data?.user?.role === "admin") {
        setUser(data.user);
      }
    } catch {
      // Unauthorized handler will redirect if session expired.
    }
  }, []);

  const requireAdmin = (element, permissions) => {
    if (!authReady) return <SessionCheckScreen />;
    if (user?.role !== "admin") {
      return <Navigate to="/login/admin" replace />;
    }
    const permList = Array.isArray(permissions) ? permissions : permissions ? [permissions] : [];
    if (permList.length > 0 && !hasAnyPermission(user, permList)) {
      return <Navigate to={getRoleHomePath(user)} replace />;
    }
    return (
      <AdminLayout user={user} onLogout={handleAdminLogout}>
        {element}
      </AdminLayout>
    );
  };

  const requireAdminBare = (element, permissions) => {
    if (!authReady) return <SessionCheckScreen />;
    if (user?.role !== "admin") {
      return <Navigate to="/login/admin" replace />;
    }
    const permList = Array.isArray(permissions) ? permissions : permissions ? [permissions] : [];
    if (permList.length > 0 && !hasAnyPermission(user, permList)) {
      return <Navigate to={getRoleHomePath(user)} replace />;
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
        {/* Public one-time device enrollment route */}
        <Route path="/device-enroll" element={<DeviceEnrollPage />} />
        {/* Admin login route (separate from Voter) */}
        <Route
          path="/login/admin"
          element={
            !authReady ? (
              <SessionCheckScreen />
            ) : user?.role === "admin" ? (
              <Navigate to={getRoleHomePath(user)} replace />
            ) : (
              <AdminLoginPage onLogin={handleAdminLogin} />
            )
          }
        />
        {/* Full-screen Broadcast Live Results (no sidebar/header clutter) */}
        <Route
          path="/admin/results/live"
          element={requireAdminBare(<LiveBroadcastDashboard />, ["results:broadcast", "results:view"])}
        />
        {/* Admin console routes with granular dynamic permissions */}
        <Route
          path="/admin"
          element={requireAdmin(<AdminDashboard user={user} />, ["dashboard:view"])}
        />
        <Route
          path="/admin/elections"
          element={requireAdmin(<ElectionsManagement user={user} />, ["elections:view"])}
        />
        <Route
          path="/admin/positions"
          element={requireAdmin(<PositionsManagement user={user} />, ["positions:view"])}
        />
        <Route
          path="/admin/candidates"
          element={requireAdmin(<CandidatesManagement user={user} />, ["candidates:view"])}
        />
        <Route
          path="/admin/audit-logs"
          element={requireAdmin(<AuditLogs user={user} />, ["audit:view"])}
        />
        <Route
          path="/admin/voters"
          element={requireAdmin(<VoterManagement user={user} />, ["voters:view"])}
        />
        <Route
          path="/admin/cards"
          element={requireAdmin(<VoterCardsRoute user={user} />, ["cards:view"])}
        />
        <Route
          path="/admin/results"
          element={requireAdmin(<Results user={user} />, ["results:view", "results:export"])}
        />
        <Route
          path="/admin/sms"
          element={requireAdmin(<SmsManagement user={user} />, ["sms:view", "sms:broadcast", "sms:configure"])}
        />
        <Route
          path="/admin/roles"
          element={requireAdmin(
            <RolesPermissions user={user} onRefreshUser={refreshAdminUser} />,
            ["roles:view", "roles:manage", "roles:grant"]
          )}
        />
        <Route
          path="/admin/settings"
          element={requireAdmin(
            <Settings user={user} onRefreshUser={refreshAdminUser} />,
            ["settings:view", "settings:manage", "admins:view", "danger:reset", "danger:purge"]
          )}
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
