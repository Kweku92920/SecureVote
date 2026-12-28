const API_URL = import.meta.env.VITE_API_URL || "/api";

let memoryAuthToken = null;
let unauthorizedHandler = null;

export const setAuthToken = (token) => {
  memoryAuthToken = token ? String(token) : null;
};

export const getAuthToken = () => memoryAuthToken;

export const setUnauthorizedHandler = (handler) => {
  unauthorizedHandler = typeof handler === "function" ? handler : null;
};

const parseResponse = async (response, { skipAuthRedirect = false, requestToken = null } = {}) => {
  const text = await response.text();
  let data = null;

  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      const contentType = response.headers.get("content-type") || "";
      if (!response.ok) {
        const message = contentType.includes("text/html")
          ? "The API endpoint was not found. Check the Vercel API deployment configuration."
          : text.trim().slice(0, 200);
        throw new Error(message || "Request failed. Please try again.");
      }
      throw new Error("The server returned an invalid response. Please try again.");
    }
  }

  if (!response.ok) {
    const tokenChangedSinceRequest = requestToken !== memoryAuthToken;
    const isAdminAuthExpired = response.status === 401 && data?.code === "AUTH_REQUIRED";
    const isVoterSessionInvalid =
      (response.status === 401 || response.status === 403) &&
      typeof data?.code === "string" &&
      (data.code === "VOTER_SESSION_REQUIRED" ||
        data.code === "VOTER_SESSION_INVALID" ||
        data.code === "VOTER_SESSION_EXPIRED" ||
        data.code === "VOTER_ACCESS_REVOKED" ||
        data.code === "VOTER_DEVICE_MISMATCH");
    if (
      (isAdminAuthExpired || isVoterSessionInvalid) &&
      !skipAuthRedirect &&
      !tokenChangedSinceRequest &&
      unauthorizedHandler
    ) {
      unauthorizedHandler(data?.code, data?.message);
    }
    const err = new Error(data?.message || "Request failed. Please try again.");
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
};

export const api = {
  request(path, options = {}) {
    const { skipAuthRedirect = false, timeoutMs = 0, headers = {}, ...fetchOptions } = options;
    const requestToken = memoryAuthToken;
    const authHeader = requestToken ? { Authorization: `Bearer ${requestToken}` } : {};
    const controller = timeoutMs > 0 ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    return fetch(`${API_URL}${path}`, {
      credentials: "include",
      ...(controller ? { signal: controller.signal } : {}),
      ...fetchOptions,
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "SecureVote",
        ...authHeader,
        ...headers,
      },
    })
      .then((response) => parseResponse(response, { skipAuthRedirect, requestToken }))
      .catch((error) => {
        if (error?.name === "AbortError") {
          const timeoutErr = new Error("Request timed out while waiting for server confirmation.");
          timeoutErr.status = 0;
          timeoutErr.isTimeout = true;
          throw timeoutErr;
        }
        if (typeof error?.status !== "number") {
          error.status = 0;
          error.isNetworkError = true;
        }
        throw error;
      })
      .finally(() => {
        if (timer) clearTimeout(timer);
      });
  },
  get(path, options = {}) {
    return this.request(path, options);
  },
  post(path, body, options = {}) {
    return this.request(path, { method: "POST", body: JSON.stringify(body), ...options });
  },
  patch(path, body, options = {}) {
    return this.request(path, { method: "PATCH", body: JSON.stringify(body), ...options });
  },
  put(path, body, options = {}) {
    return this.request(path, { method: "PUT", body: JSON.stringify(body), ...options });
  },
  delete(path, options = {}) {
    return this.request(path, { method: "DELETE", ...options });
  },
};

export const formatDateRange = (startTime, endTime) => {
  const format = (value) => {
    if (!value) return "TBD";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "TBD";
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };
  return `${format(startTime)} – ${format(endTime)}`;
};

