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

const parseResponse = async (response) => {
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
    if (response.status === 401 && data?.code === "AUTH_REQUIRED" && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw new Error(data?.message || "Request failed. Please try again.");
  }

  return data;
};

export const api = {
  request(path, options = {}) {
    const authHeader = memoryAuthToken ? { Authorization: `Bearer ${memoryAuthToken}` } : {};
    return fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...authHeader,
        ...(options.headers || {}),
      },
    }).then(parseResponse);
  },
  get(path) {
    return this.request(path);
  },
  post(path, body) {
    return this.request(path, { method: "POST", body: JSON.stringify(body) });
  },
  patch(path, body) {
    return this.request(path, { method: "PATCH", body: JSON.stringify(body) });
  },
  put(path, body) {
    return this.request(path, { method: "PUT", body: JSON.stringify(body) });
  },
  delete(path) {
    return this.request(path, { method: "DELETE" });
  },
};

export const formatDateRange = (startTime, endTime) => {
  const format = (value) => {
    if (!value) return "TBD";
    return new Date(value).toLocaleDateString();
  };
  return `${format(startTime)} - ${format(endTime)}`;
};
