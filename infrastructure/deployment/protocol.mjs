// Dave v3.0.0-beta.1 IDaveAppFactory and the associated v3 application.
import { parseAbi, zeroAddress, zeroHash, isAddress } from "viem";
import { mainnet, sepolia } from "viem/chains";
import economy from "../../application/backend/economy.json" with { type: "json" };
import networks from "../tokens/networks.json" with { type: "json" };
import local from "../tokens/assets.json" with { type: "json" };

export function planFor(name, operator, hash) {
  if (!["testnet", "mainnet"].includes(name))
    throw Error("Choose testnet or mainnet");
  const p = networks[name];
  if (
    !isAddress(operator || "") ||
    [
      zeroAddress,
      local.operator,
      local.token,
      networks.portal,
      networks.inputBox,
      p.token,
      p.factory,
    ].includes(operator.toLowerCase())
  )
    throw Error(
      "Supply a dedicated public operator address for the hosting fee",
    );
  if (hash !== undefined && !/^0x[0-9a-f]{64}$/.test(hash))
    throw Error("Invalid machine hash");
  return {
    name,
    hash,
    factory: p.factory,
    versions: economy.versions,
    stagingBlocks: p.stagingBlocks,
    inputBox: networks.inputBox,
    assets: {
      chain: p.chain,
      token: p.token,
      portal: networks.portal,
      operator: operator.toLowerCase(),
    },
  };
}
export const chainFor = (plan) => (plan.assets.chain === 1 ? mainnet : sepolia);
const params =
  "bytes32,uint256,address,address[],(address,uint8,uint8,uint64,address),bytes32";
export const abi = parseAbi([
  "function calculateDaveAppAddress(" +
    params +
    ") view returns (address,address)",
  "function newDaveApp(" + params + ") returns (address,address)",
  "function isForeclosed() view returns (bool)",
  "function getTemplateHash() view returns (bytes32)",
  "function getInputBox() view returns (address)",
  "function getOutputsMerkleRootValidator() view returns (address)",
  "function getApplicationContract() view returns (address)",
  "function getClaimStagingPeriod() view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
]);
export function deployment(plan) {
  // No sentry manager, sentries or foreclosure drive. Same image + settings
  // deliberately resolves to the same app so an interrupted run can resume.
  return {
    address: plan.factory,
    abi,
    functionName: "newDaveApp",
    args: [
      plan.hash,
      BigInt(plan.stagingBlocks),
      zeroAddress,
      [],
      [zeroAddress, 0, 0, 0n, zeroAddress],
      zeroHash,
    ],
  };
}
export async function checkInfrastructure(rpc, plan) {
  if ((await rpc.getChainId()) !== plan.assets.chain)
    throw Error("Wrong Ethereum network");
  const { token, portal } = plan.assets;
  const hasCode = async (address) => {
    const code = await rpc.getCode({ address });
    return Boolean(code && code !== "0x");
  };
  for (const address of [plan.factory, plan.inputBox, token, portal]) {
    if (!(await hasCode(address))) throw Error("Missing contract " + address);
  }
  const read = (address, functionName) =>
    rpc.readContract({ address, abi, functionName });
  if (
    (await read(token, "decimals")) !== 18 ||
    (await read(token, "symbol")) !== "CTSI"
  )
    throw Error("Unexpected CTSI token");
  return { hasCode, read };
}
export async function checkChain(rpc, plan) {
  const { hasCode, read } = await checkInfrastructure(rpc, plan);
  const [app, consensus] = await rpc.readContract({
    ...deployment(plan),
    functionName: "calculateDaveAppAddress",
  });
  const exists = await hasCode(app);
  if (exists) {
    if (
      (await read(app, "isForeclosed")) ||
      (await read(app, "getInputBox")).toLowerCase() !== plan.inputBox ||
      (await read(app, "getTemplateHash")).toLowerCase() !== plan.hash ||
      (await read(app, "getOutputsMerkleRootValidator")).toLowerCase() !==
        consensus.toLowerCase() ||
      (await read(consensus, "getApplicationContract")).toLowerCase() !==
        app.toLowerCase() ||
      (await read(consensus, "getClaimStagingPeriod")) !==
        BigInt(plan.stagingBlocks)
    )
      throw Error("Application or Dave consensus mismatch");
  }
  return { app, consensus, exists };
}
