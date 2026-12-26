// Prepare one image. Never carry the local test operator over to a public chain.
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
const operator = process.argv[2];
if (!/^0x[0-9a-fA-F]{40}$/.test(operator) || BigInt(operator) === 0n)
  throw Error("Supply the public Sepolia operator address");
const local = JSON.parse(readFileSync("backend/assets.json"));
const config = {
  chain: 11155111,
  portal: local.portal,
  token: "0xdfc2e94264261a1f9d2a754cf20055bc6287ae5b",
  operator: operator.toLowerCase(),
};
if ([local.operator, config.portal, config.token].includes(config.operator))
  throw Error("Use a dedicated operator wallet");
const path = "backend/deployment.json";
writeFileSync(path, JSON.stringify(config), { flag: "wx" });
try {
  console.log("Sepolia guest configuration", config);
  execFileSync("cartesi", ["build"], { stdio: "inherit" });
} finally {
  unlinkSync(path);
}
