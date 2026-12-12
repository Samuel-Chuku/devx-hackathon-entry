// Only cbor.encode(Buffer) (a byte string) is used by @meshsdk/provider.
import { Buffer } from "buffer";
function encode(b: Uint8Array): Buffer {
  const n = b.length;
  const head = n < 24 ? [0x40 + n] : n < 256 ? [0x58, n] : n < 65536 ? [0x59, n >> 8, n & 255] : [0x5a, (n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  return Buffer.concat([Buffer.from(head), Buffer.from(b)]);
}
export default { encode };
export { encode };
