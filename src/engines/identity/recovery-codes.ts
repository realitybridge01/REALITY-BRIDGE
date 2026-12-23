import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
export const RECOVERY_CODE_TTL_DAYS = 365;
export const RECOVERY_CODE_COUNT = 10;
export interface IssuedRecoveryCode { code: string; codeHash: string }
export function createRecoveryCode(): IssuedRecoveryCode {
 const code = "RB-" + randomBytes(24).toString("base64url").toUpperCase();
 return { code, codeHash: hashRecoveryCode(code) };
}
export function hashRecoveryCode(code: string): string {
 if (typeof code !== "string" || !/^RB-[A-Z0-9_-]{32}$/.test(code)) throw new Error("recovery_code_invalid");
 return createHash("sha256").update(code, "utf8").digest("hex");
}
export function recoveryCodeHashesMatch(candidate: string, expectedHash: string): boolean {
 let candidateHash: string;
 try { candidateHash = hashRecoveryCode(candidate); } catch { return false; }
 if (!/^[a-f0-9]{64}$/.test(expectedHash)) return false;
 return timingSafeEqual(Buffer.from(candidateHash, "hex"), Buffer.from(expectedHash, "hex"));
}
