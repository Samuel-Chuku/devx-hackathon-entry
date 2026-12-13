import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Mesh in the browser needs a few Node shims (found in S0 spike S3): crypto
// (randomBytes), cbor (one byte-string encode), events, buffer, plus the
// window.process global set in index.html before any module loads.
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  // Only DEMETER_* variables from web/.env reach the browser bundle.
  envPrefix: "DEMETER_",
  server: { port: 5173 },
  resolve: {
    alias: {
      crypto: here("./src/shims/crypto.ts"),
      cbor: here("./src/shims/cbor.ts"),
      events: here("./src/shims/events.ts"),
      buffer: "buffer/",
      // The published preprod deployment (public chain data), written by the
      // off-chain `deploy`, `publish-scripts` and `treasury-init`.
      "@sworn/deployment": here("../off-chain/deployment.preprod.json"),
    },
    // sworn-off-chain is linked from ../off-chain: make it use this app's copy
    // of Mesh, so there is one Mesh (and one wallet class) in the bundle.
    dedupe: ["@meshsdk/core", "@contracts-library/meshjs", "react", "react-dom"],
  },
  define: { "process.env.NODE_DEBUG": "false" },
  // Mesh's CBOR library has CommonJS files that require each other in a loop
  // (SubCborRef extends CborRef). Rollup's default ordering hands one of them
  // an unfinished module, so the production bundle crashed on load ("Class
  // extends value undefined") while the dev server worked. Strict requires
  // evaluate each require in place, as Node does.
  build: { target: "esnext", commonjsOptions: { strictRequires: true } },
  optimizeDeps: { esbuildOptions: { target: "esnext" } },
  test: { environment: "node" },
} as never);
