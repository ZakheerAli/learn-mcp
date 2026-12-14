import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// Match Better Auth's scrypt parameters and stored format so existing accounts still work.
const options = { N: 16_384, r: 16, p: 1, maxmem: 64 * 1024 * 1024 };
const keyLength = 64;

function deriveKey(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, keyLength, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = await deriveKey(password, salt);
  return salt + ":" + key.toString("hex");
}

export async function verifyPassword({ hash, password }: { hash: string; password: string }) {
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(hash)) return false;
  const [salt, expected] = hash.split(":");
  return timingSafeEqual(await deriveKey(password, salt), Buffer.from(expected, "hex"));
}
