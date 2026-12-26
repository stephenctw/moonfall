import { useEffect, useState } from "react";
import { app } from "../deployment/deployment";
import { checkNode } from "../cartesi/safety";
import { rpc } from "./client";

export function estimateGasReserve(gas: number, quote: number, rate: number) {
  const budget = Math.max(gas, quote * 1.5);
  return { budget, reserve: Math.ceil((2400000 * budget * rate) / 1e9) };
}

// Keep read-only browsing available while the wallet or node catches up.
export function useRegistration(gas: number, rate: number) {
  const [lag, setLag] = useState<number>();
  // Reserve 2.4M gas for turns, runoffs and token operations. Never lower the manual cap.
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

  const { budget, reserve } = estimateGasReserve(gas, quote, rate);
  const unavailable =
    gas <= 0 ||
    rate <= 0 ||
    !Number.isSafeInteger(reserve) ||
    (!!app && (quote <= 0 || lag === undefined));
  function unsafe(amount: number) {
    return !!app && !!amount && (unavailable || reserve * 25 > amount);
  }
  async function verifyMargin(amount: number) {
    if (!app || !amount) return;
    await checkNode();
    const price = Number(await rpc.getGasPrice()) / 1e9;
    const fresh = estimateGasReserve(gas, price, rate).reserve;
    if (
      unsafe(amount) ||
      price <= 0 ||
      !Number.isSafeInteger(fresh) ||
      fresh * 25 > amount
    )
      throw Error("Insufficient gas margin. Registration stopped.");
  }
  return { budget, reserve, lag, unavailable, unsafe, verifyMargin };
}
