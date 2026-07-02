import { NextFunction, Request, Response } from "express";

/**
 * Permissive CORS so the browser demo (GitHub Pages) can call this service
 * directly. Intentionally open (`*`): the service holds a demo Bloom filter
 * and a throwaway key — nothing sensitive to protect with an origin
 * allow-list. Tighten `Allow-Origin` if you ever put real data behind it.
 */
export function cors(req: Request, res: Response, next: NextFunction): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type, x-api-key");
  res.setHeader("Access-Control-Max-Age", "86400");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
}
