/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly DEMETER_API_KEY?: string;
}
declare module "@sworn/deployment" {
  import type { SettingsDeployment, RefScripts, TreasuryDeployment } from "sworn-off-chain";
  const deployment: {
    settings: SettingsDeployment;
    quote: string;
    refScripts?: RefScripts;
    treasury?: TreasuryDeployment;
  };
  export default deployment;
}
