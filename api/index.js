import { app } from "../backend/src/server.js";

// Vercel strips the /api function prefix before passing the request to the
// handler, while the existing Express routes intentionally include /api.
// Normalize both forms so local and deployed requests use the same endpoints.
const handler = (req, res) => {
  if (!req.url.startsWith("/api")) {
    req.url = `/api${req.url}`;
  }
  return app(req, res);
};

export default handler;
