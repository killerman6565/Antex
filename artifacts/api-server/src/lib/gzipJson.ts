import { gzip } from "node:zlib";
import type { NextFunction, Request, Response } from "express";

// Sends JSON answers compressed when the browser accepts it and the answer is bigger than 1 kB. The long lists (stock, orders, receivings,
// the dashboard rows) shrink to a fifth or less, which is most of the wait on a slow connection. It only touches res.json, so nothing
// else about a route changes, and an answer it cannot compress goes out as before.
export function gzipJson(req: Request, res: Response, next: NextFunction): void {
  if (!/\bgzip\b/.test(String(req.headers["accept-encoding"] || ""))) {
    next();
    return;
  }
  const original = res.json.bind(res);
  res.json = (body?: any) => {
    let text: string;
    try {
      text = JSON.stringify(body);
    } catch {
      return original(body);
    }
    if (text === undefined || text.length < 1024 || res.headersSent) return original(body);
    gzip(text, (err, buf) => {
      if (err || res.headersSent) {
        if (!res.headersSent) res.type("json").send(text);
        return;
      }
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Vary", "Accept-Encoding");
      res.type("json").send(buf);
    });
    return res;
  };
  next();
}
