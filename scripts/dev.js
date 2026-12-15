import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const children = [];

function run(command, args, shell = false) {
  const child = spawn(command, args, {
    cwd: root,
    stdio: "inherit",
    shell,
  });
  children.push(child);
  child.on("exit", (code, signal) => {
    if (signal || code === 0 || code == null) return;
    stop(code);
  });
}

function stop(code = 0) {
  for (const child of children) {
    if (!child.killed) child.kill();
  }
  process.exit(code);
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

const enWindows = process.platform === "win32";

run(process.execPath, ["--watch", "--disable-warning=ExperimentalWarning", "server/src/index.js"]);
// En Windows, Node 24 rechaza spawn("npm.cmd") sin shell (EINVAL).
// El comando va en un solo string para no disparar DEP0190.
run(
  enWindows ? "npm run dev --prefix client" : "npm",
  enWindows ? [] : ["run", "dev", "--prefix", "client"],
  enWindows,
);
