// Node globals first: Mesh's dependencies read Buffer and global at load.
import "./shims/globals";
import "./styles/tokens.css";
import "./styles/base.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { initTheme } from "./shell/theme";
import { WalletProvider } from "./wallet";

initTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WalletProvider>
      <App />
    </WalletProvider>
  </StrictMode>,
);
