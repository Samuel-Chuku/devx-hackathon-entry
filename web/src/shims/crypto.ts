export const randomFillSync = <T extends ArrayBufferView>(b: T): T => (globalThis.crypto.getRandomValues(b as any), b);
export const randomBytes = (n: number) => randomFillSync(new Uint8Array(n));
export const pbkdf2Sync = () => { throw new Error("pbkdf2Sync is not available in the browser"); };
export default { randomFillSync, randomBytes, pbkdf2Sync };
