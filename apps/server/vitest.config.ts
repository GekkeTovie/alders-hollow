import { defineConfig } from "vitest/config";

// Server tests are heavy simulation/DB integrations (tenDays runs 10 in-world
// days, ~2-4 min). With the default forks pool on a 16-core machine, all files
// start at once and starve the Vitest main process; its 60 s birpc timeout for
// worker -> main RPC (onTaskUpdate) then fails a fully green run with exit 1.
// Cap the workers and give slow integration tests headroom.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts", "src/**/*.test.ts"],
    pool: "threads",
    minWorkers: 1,
    maxWorkers: 3,
    testTimeout: 120000,
    hookTimeout: 60000,
    teardownTimeout: 30000,
  },
});
