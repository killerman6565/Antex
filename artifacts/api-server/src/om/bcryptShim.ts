import { scrypt, randomBytes, timingSafeEqual } from "crypto";

// Minimal stand-in for bcrypt. Order Management sign-in is replaced by Clerk,
// so this only satisfies the legacy users table code.
function derive(pw: string, salt: string): Promise<Buffer> {
  return new Promise((res, rej) => scrypt(pw, salt, 64, (e, k) => (e ? rej(e) : res(k))));
}

export default {
  async hash(pw: string, _rounds?: number): Promise<string> {
    const salt = randomBytes(16).toString("hex");
    return salt + ":" + (await derive(pw, salt)).toString("hex");
  },
  async compare(pw: string, stored: string): Promise<boolean> {
    const [salt, hex] = stored.split(":");
    if (!salt || !hex) return false;
    const key = await derive(pw, salt);
    const a = Buffer.from(hex, "hex");
    return a.length === key.length && timingSafeEqual(a, key);
  },
};
