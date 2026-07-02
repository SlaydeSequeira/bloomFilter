import { Request, Response, Router } from "express";
import { optimalParams } from "../core/bloomFilter";
import { FilterService } from "../core/filterService";
import { randomUsernames } from "../demo/usernames";
import { apiKeyAuth } from "../middleware/apiKey";

/** Bounds that keep the demo snappy and the grid renderable. */
const MAX_BITS = 1 << 16; // 65,536
const MAX_SEED = 500;
const MAX_USERNAME_LEN = 64;

function readUsername(req: Request): string | null {
  const raw = req.body?.username ?? req.query.username;
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (!v || v.length > MAX_USERNAME_LEN) return null;
  return v;
}

function badUsername(res: Response): void {
  res.status(400).json({
    error: "invalid_username",
    message: `Provide \`username\` as a non-empty string (max ${MAX_USERNAME_LEN} chars).`,
  });
}

/**
 * The service API.
 *
 *   GET  /v1/filter          full snapshot: geometry, stats, bit array
 *   POST /v1/add             { username }              claim a username
 *   POST /v1/check           { username }  (or GET ?username=)  availability
 *   POST /v1/seed            { count? }                add random usernames
 *   POST /v1/reset           { m?, k? } | { expectedItems?, targetFpr? }
 *   GET  /v1/items           demo ledger of actually-added usernames
 *
 * check/add return the probed bit indices so a UI can show exactly which
 * "places" in the filter a username maps to.
 */
export function filterRouter(service: FilterService): Router {
  const router = Router();
  router.use(apiKeyAuth);

  router.get("/filter", (_req, res) => {
    res.json(service.snapshot());
  });

  router.post("/add", (req: Request, res: Response) => {
    const username = readUsername(req);
    if (!username) return badUsername(res);
    const result = service.add(username);
    res.json({
      username: service.normalize(username),
      ...result,
      filter: service.stats(),
    });
  });

  const check = (req: Request, res: Response) => {
    const username = readUsername(req);
    if (!username) return badUsername(res);
    const result = service.check(username);
    res.json({
      username: service.normalize(username),
      ...result,
      // Spelled-out verdict so demo callers don't have to derive it.
      verdict: result.maybePresent ? "possibly_taken" : "definitely_available",
      filter: service.stats(),
    });
  };
  router.post("/check", check);
  router.get("/check", check);

  router.post("/seed", (req: Request, res: Response) => {
    const count = Number(req.body?.count ?? 25);
    if (!Number.isInteger(count) || count < 1 || count > MAX_SEED) {
      res.status(400).json({
        error: "invalid_count",
        message: `\`count\` must be an integer in 1..${MAX_SEED}.`,
      });
      return;
    }
    const added = randomUsernames(count).map((u) => {
      const { indices, newlySet } = service.add(u);
      return { username: u, indices, newlySet };
    });
    res.json({ added, filter: service.snapshot() });
  });

  router.post("/reset", (req: Request, res: Response) => {
    try {
      let m: number;
      let k: number;
      if (req.body?.expectedItems != null || req.body?.targetFpr != null) {
        // Size the filter from intent: "n items at p false-positive rate".
        const optimal = optimalParams(
          Number(req.body?.expectedItems ?? 100),
          Number(req.body?.targetFpr ?? 0.01)
        );
        m = optimal.m;
        k = optimal.k;
      } else {
        m = Number(req.body?.m ?? 512);
        k = Number(req.body?.k ?? 4);
      }
      if (m > MAX_BITS) {
        throw new Error(`bloom: \`m\` must be <= ${MAX_BITS}`);
      }
      service.reset(m, k);
      res.json({ reset: true, filter: service.snapshot() });
    } catch (err) {
      res.status(400).json({ error: "bad_params", message: (err as Error).message });
    }
  });

  router.get("/items", (req: Request, res: Response) => {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 500));
    res.json(service.items(limit));
  });

  return router;
}
