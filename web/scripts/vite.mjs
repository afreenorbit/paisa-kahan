// Runs Vite with a 1 MB HTTP header limit. Browsers send every cookie set for "localhost"
// by other local projects, and Node's default 16 KB limit answers those requests with 431.
// Usage: node scripts/vite.mjs [vite args...]
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const viteBin = join(dirname(require.resolve("vite/package.json")), "bin", "vite.js");
const child = spawn(process.execPath, ["--max-http-header-size=1048576", viteBin, ...process.argv.slice(2)], { stdio: "inherit" });
child.on("exit", (code, signal) => (signal ? process.kill(process.pid, signal) : process.exit(code ?? 0)));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
