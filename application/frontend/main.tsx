import { app, remote } from "../../infrastructure/deployment/deployment";
import React from "react";
import { createRoot } from "react-dom/client";
import { Discover } from "./Discover";
import { App } from "./App";
import "./theme.css";

const query = new URLSearchParams(location.search);
const playDevnet = import.meta.env.MODE === "devnet" && app && !remote;
const Devnet =
  import.meta.env.MODE === "devnet"
    ? React.lazy(() => import("./Showcase"))
    : null;
createRoot(document.getElementById("root")!).render(
  ["learn", "explore"].includes(query.get("view") ?? "") ? (
    <Discover explore={query.get("view") === "explore"} />
  ) : playDevnet && Devnet ? (
    <React.Suspense fallback={<p>Loading Devnet…</p>}>
      <Devnet lobby={App} />
    </React.Suspense>
  ) : (
    <App />
  ),
);
