"use strict";

const http = require("node:http");

const MAX_POLL_AGE_MS = 5 * 60_000;

function healthReport({ ready, lastPollAt, stopping = false }, now = Date.now(), maxPollAgeMs = MAX_POLL_AGE_MS) {
  const pollAge = lastPollAt ? Math.max(0, now - lastPollAt) : null;
  const polling = pollAge !== null && pollAge <= maxPollAgeMs;
  const ok = Boolean(ready) && polling && !stopping;
  return {
    code: ok ? 200 : 503,
    body: {
      status: stopping ? "stopping" : ok ? "ok" : lastPollAt || ready ? "degraded" : "starting",
      gateway_ready: Boolean(ready),
      last_poll_at: lastPollAt ? new Date(lastPollAt).toISOString() : null,
      last_poll_age_seconds: pollAge === null ? null : Math.round(pollAge / 1000),
    },
  };
}

function startHealthServer({ port, host = "0.0.0.0", status, maxPollAgeMs = MAX_POLL_AGE_MS }) {
  const server = http.createServer((req, res) => {
    const pathname = (req.url || "/").split("?")[0];
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    if (pathname !== "/health") {
      res.writeHead(404, { "Content-Type": "application/json" }).end('{"error":"not found"}');
      return;
    }
    const report = healthReport(status(), Date.now(), maxPollAgeMs);
    res
      .writeHead(report.code, { "Content-Type": "application/json", "Cache-Control": "no-store" })
      .end(req.method === "HEAD" ? undefined : JSON.stringify(report.body));
  });
  server.requestTimeout = 5_000;
  server.headersTimeout = 5_000;

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      server.on("error", (error) => console.error("health server error:", error?.message || error));
      resolve({
        port: server.address().port,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
            server.closeAllConnections?.();
          }),
      });
    });
  });
}

module.exports = { MAX_POLL_AGE_MS, healthReport, startHealthServer };
