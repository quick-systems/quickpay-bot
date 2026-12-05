"use strict";

const port = Number(process.env.HEALTH_PORT);

if (!process.env.HEALTH_PORT) process.exit(0);
if (!Number.isInteger(port) || port < 1 || port > 65535) process.exit(1);

fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3_000) })
  .then((res) => process.exit(res.status === 200 ? 0 : 1))
  .catch(() => process.exit(1));
