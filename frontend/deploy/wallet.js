import { createPublicClient, createWalletClient, custom } from "viem";
import { chainFor, checkChain, deployment } from "./protocol.mjs";
const plan = __MOONFALL_PLAN__;
const chain = chainFor(plan);
const el = (id) => document.getElementById(id);
el("title").textContent += " · " + chain.name;
el("risk").textContent =
  chain.id === 1
    ? "Ethereum mainnet uses real ETH and CTSI. This beta deployment has not been audited."
    : "Sepolia uses test ETH and test CTSI.";
el("plan").textContent = JSON.stringify(plan, null, 2);
let checked = false;
function invalidate() {
  checked = false;
  el("send").disabled = true;
}
for (const event of ["accountsChanged", "chainChanged"])
  window.ethereum?.on?.(event, invalidate);
async function run(broadcast) {
  if (broadcast && !checked) return;
  invalidate();
  el("check").disabled = true;
  let tx = "";
  const status = el("status");
  try {
    if (!window.ethereum) throw Error("Install MetaMask to deploy");
    const transport = custom(window.ethereum);
    const wallet = createWalletClient({ chain, transport });
    const rpc = createPublicClient({ chain, transport });
    const [account] = await wallet.requestAddresses();
    if (account.toLowerCase() !== plan.assets.operator)
      throw Error("Select the operator wallet shown above");
    status.textContent = "Checking " + chain.name;
    const prediction = await checkChain(rpc, plan);
    const summary =
      "Application " + prediction.app + "\nDave " + prediction.consensus;
    if (!prediction.exists) {
      const call = { ...deployment(plan), account };
      const { request } = await rpc.simulateContract(call);
      const gas = await rpc.estimateContractGas(call);
      if (!broadcast) {
        status.textContent =
          summary +
          "\nEstimated deployment gas " +
          gas +
          "\nReview these details before signing.";
        checked = true;
        el("send").disabled = false;
        return;
      }
      if (
        chain.id === 1 &&
        prompt("Type MAINNET to deploy with real funds") !== "MAINNET"
      )
        return;
      tx = await wallet.writeContract(request);
      status.textContent = "Waiting for " + tx;
      const receipt = await rpc.waitForTransactionReceipt({
        hash: tx,
        timeout: 180000,
      });
      if (receipt.status !== "success") throw Error("Transaction reverted");
      if (!(await checkChain(rpc, plan)).exists)
        throw Error("Deployment not found");
    }
    status.textContent =
      summary +
      "\nVerified on " +
      chain.name +
      ". Register the snapshot and start your validator.\n./start site " +
      plan.name +
      " " +
      prediction.app +
      " https://YOUR-NODE";
  } catch (error) {
    status.textContent =
      (tx ? tx + "\n" : "") + (error.shortMessage || error.message);
  } finally {
    el("check").disabled = false;
  }
}
el("check").onclick = () => run(false);
el("send").onclick = () => run(true);
