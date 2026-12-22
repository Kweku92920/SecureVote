const API_URL = import.meta.env.VITE_API_URL || "/api";

const parseResponse = async (response) => {
  const text = await response.text();
  let data = null;

  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // Vercel/proxy errors can be plain text or HTML instead of JSON.
      // Keep the user-facing error useful and avoid leaking the parser error.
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
    throw new Error(data?.message || "Request failed. Please try again.");
  }

  return data;
};

export const api = {
  request(path, options = {}) {
    return fetch(`${API_URL}${path}`, {
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
      ...options,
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
