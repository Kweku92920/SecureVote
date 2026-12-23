import { app } from "../backend/src/server.js";

// Vercel may strip the /api function prefix before invoking the handler,
// while Express routes include /api. Normalize safely for both cases.
const handler = (req, res) => {
  const rawUrl = req.url || "/";
  const normalizedUrl = rawUrl.startsWith("/") ? rawUrl : `/${rawUrl}`;
  if (!normalizedUrl.startsWith("/api")) {
    req.url = `/api${normalizedUrl}`;
  } else {
    req.url = normalizedUrl;
  }
  return app(req, res);
};

export default handler;
