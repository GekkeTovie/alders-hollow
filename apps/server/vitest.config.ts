import { defineConfig } from "vitest/config";

// Server tests are heavy simulation/DB integrations (tenDays runs 10 in-world
// days, ~2-4 min). With the default forks pool on a 16-core machine, all files
// start at once and starve the Vitest main process; its fixed 60 s birpc
// timeout for worker -> main RPC (onTaskUpdate) then fails a green run with
// exit 1. Keep the small worker cap, but use the forks pool: worker threads
// share one process where the native better-sqlite3 addon is loaded into
// several isolates at once, which intermittently crashed the run with a native
// access violation (exit 3221225477) on Windows. Each forked worker process
// keeps its own isolate and native state. Slow integration tests need headroom.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts", "src/**/*.test.ts"],
    pool: "forks",
    minWorkers: 1,
    maxWorkers: 3,
    reporter: "dot",
    silent: true,
    testTimeout: 120000,
    hookTimeout: 60000,
    teardownTimeout: 30000,
  },
});
