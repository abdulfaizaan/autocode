import { spawnSync } from "node:child_process";

const checks = [
  "npm test --prefix autosite-api",
  "npm test --prefix autowebsite-frontend",
  "npm run lint --prefix autowebsite-frontend",
  "npm run build --prefix autowebsite-frontend",
];

for (const command of checks) {
  console.log(`\n> ${command}`);
  const result = spawnSync(command, {
    stdio: "inherit",
    shell: true,
  });
  if (result.status !== 0) {
    console.error(`FAILED: ${command}`);
    process.exit(result.status || 1);
  }
  console.log(`PASSED: ${command}`);
}

console.log("\nAll self-checks passed.");
