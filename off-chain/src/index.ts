// Library entry point. Re-exports the framework-agnostic core so the package
// can be imported from a backend or a frontend:
//
//   import { SwornContract, ProtocolSettings } from "sworn-off-chain";
//
// Node-only helpers (environment, persisted deployments) live behind the
// "sworn-off-chain/node" subpath so they never reach a browser bundle.
export * from "./contract.js";
export * from "./settings.js";
export * from "./sworn.js";
export * from "./testToken.js";
export * from "./treasury.js";
