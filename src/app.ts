import express, { NextFunction, Request, Response } from "express";
import { FilterService } from "./core/filterService";
import { filterRouter } from "./routes/filter";
import { cors } from "./middleware/cors";

/** Builds the Express app. Kept separate from server bootstrap for testability. */
export function createApp(service: FilterService) {
  const app = express();
  app.use(cors);
  app.use(express.json());

  // Liveness probe for Render's health check — and the demo page's warm-up ping.
  app.get("/healthz", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });

  app.get("/", (_req, res) => {
    res.json({
      service: "bloom-filter-service",
      endpoints: {
        "GET /v1/filter": "Filter snapshot: m, k, stats, bit array (base64 + set indices)",
        "POST /v1/add": "Claim a username: { username }",
        "POST /v1/check": "Is a username available? { username } (GET ?username= works too)",
        "POST /v1/seed": "Add random usernames: { count }",
        "POST /v1/reset": "New empty filter: { m, k } or { expectedItems, targetFpr }",
        "GET /v1/items": "Demo ledger of usernames actually added",
        "GET /healthz": "Health check",
      },
    });
  });

  app.use("/v1", filterRouter(service));

  // Central error handler.
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    res.status(500).json({ error: "internal_error", message: err.message });
  });

  return app;
}
