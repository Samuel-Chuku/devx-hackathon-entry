// Node globals first: Mesh's dependencies read Buffer and global at load.
import "./shims/globals";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { WalletProvider } from "./wallet";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WalletProvider>
      <App />
    </WalletProvider>
  </StrictMode>,
);
