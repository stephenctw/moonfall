import { useEffect, useState } from "react";
import { app } from "../deployment/deployment";
import { checkNode } from "../cartesi/safety";
import { rpc } from "./client";

import { gasUnits, minimumStake } from "../../application/economy";
export function estimateGasReserve(
  gas: number,
  quote: number,
  rate: number,
  capacity = 6,
) {
  const budget = Math.max(gas, quote * 1.5);
  return {
    budget,
    reserve: Math.ceil((gasUnits(capacity) * budget * rate) / 1e9),
  };
}

// Keep read-only browsing available while the wallet or node catches up.
export function useRegistration(gas: number, rate: number, capacity = 6) {
  const [lag, setLag] = useState<number>();
  // Preserve the manual floor when the live quote drops.
  const [quote, quoteGas] = useState(0);
  useEffect(() => {
    if (!app) return;
    let live = true;
    const refresh = () =>
      rpc
        .getGasPrice()
        .then((v) => {
          if (live) quoteGas(Number(v) / 1e9);
        })
        .catch(() => {
          if (live) quoteGas(-1);
        });
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (!app) return;
    let active = true;
    const refresh = () =>
      checkNode()
        .then((v) => {
          if (active) setLag(v);
        })
        .catch(() => {
          if (active) setLag(undefined);
        });
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const reserveFor = (size: number) =>
    estimateGasReserve(gas, quote, rate, size).reserve;
  const { budget, reserve } = estimateGasReserve(gas, quote, rate, capacity);
  const unavailable =
    gas <= 0 ||
    rate <= 0 ||
    !Number.isSafeInteger(reserve) ||
    (!!app && (quote <= 0 || lag === undefined));
  function unsafe(amount: number, size = capacity) {
    return (
      !!app &&
      !!amount &&
      (unavailable || minimumStake(size, reserveFor(size)) > amount)
    );
  }
  async function verifyMargin(amount: number, size = capacity) {
    if (!app || !amount) return;
    await checkNode();
    const price = Number(await rpc.getGasPrice()) / 1e9;
    const fresh = estimateGasReserve(gas, price, rate, size).reserve;
    if (
      unsafe(amount, size) ||
      price <= 0 ||
      !Number.isSafeInteger(fresh) ||
      minimumStake(size, fresh) > amount
    )
      throw Error("Insufficient gas margin. Registration stopped.");
  }
  return {
    budget,
    reserve,
    reserveFor,
    lag,
    unavailable,
    unsafe,
    verifyMargin,
  };
}
