import { spawnSync } from "node:child_process";

function run(command, args) {
  console.log(`> ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run("npm", ["run", "typecheck"]);
run("npm", ["run", "check:author"]);
run("npm", ["run", "build"]);
run("npm", ["test"]);
run("npm", ["pack", "--dry-run"]);
