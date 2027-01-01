import { parseAbi } from "viem";
export const addInput = "function addInput(address,bytes) returns(bytes32)";
export const getInputBox = "function getInputBox() view returns(address)";
export const wasOutputExecuted =
  "function wasOutputExecuted(uint256) view returns(bool)";
export const inputBoxAbi = parseAbi([addInput]);
export const consensusAbi = parseAbi([
  "function getOutputsMerkleRootValidator() view returns(address)",
  "function wasInputFinalized(address,uint256,uint256) view returns(bool)",
  "function getClaimStagingPeriod() view returns(uint256)",
  "function getCurrentSealedEpoch() view returns(uint256,uint256,uint256,address,bool,uint256,bytes32,bytes32)",
  "function getMatchCreatedCount() view returns(uint256)",
]);
