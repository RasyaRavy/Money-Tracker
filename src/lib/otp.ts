import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { emailVerificationTokens, users } from "@/db/schema";

const OTP_TTL_MS = 10 * 60 * 1000; // 10 menit
const MAX_OTP_ATTEMPTS = 5;

function hashOtp(email: string, code: string): string {
  const secret = process.env.AUTH_SECRET || "money-tracker-otp-fallback";
  return crypto
    .createHmac("sha256", secret)
    .update(`${email.toLowerCase()}:${code}`)
    .digest("hex");
}

function safeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function issueVerificationOtp(
  userId: string,
  email: string
): Promise<string> {
  const normalizedEmail = email.trim().toLowerCase();
  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = hashOtp(normalizedEmail, code);
  const now = Date.now();

  const db = getDb();
  // Invalidate any previous OTPs for this user
  await db
    .delete(emailVerificationTokens)
    .where(eq(emailVerificationTokens.userId, userId));

  await db.insert(emailVerificationTokens).values({
    id: `otp_${crypto.randomUUID()}`,
    userId,
    email: normalizedEmail,
    codeHash,
    expiresAt: now + OTP_TTL_MS,
    attempts: 0,
    createdAt: now,
  });

  return code;
}

export type VerifyOtpResult =
  | { ok: true; userId: string }
  | { ok: false; error: string; status: number };

export async function verifyEmailOtp(
  email: string,
  code: string
): Promise<VerifyOtpResult> {
  const normalizedEmail = email.trim().toLowerCase();
  const cleanCode = code.trim();

  if (!/^\d{6}$/.test(cleanCode)) {
    return {
      ok: false,
      error: "Kode verifikasi harus berupa 6 digit angka.",
      status: 400,
    };
  }

  const db = getDb();
  const tokens = await db
    .select()
    .from(emailVerificationTokens)
    .where(eq(emailVerificationTokens.email, normalizedEmail))
    .orderBy(desc(emailVerificationTokens.createdAt))
    .limit(1);

  const token = tokens[0];
  if (!token) {
    return {
      ok: false,
      error: "Kode verifikasi tidak ditemukan atau sudah kedaluwarsa. Minta kode baru.",
      status: 400,
    };
  }

  if (Date.now() > token.expiresAt) {
    await db
      .delete(emailVerificationTokens)
      .where(eq(emailVerificationTokens.id, token.id));
    return {
      ok: false,
      error: "Kode verifikasi sudah kedaluwarsa. Silakan kirim ulang kode baru.",
      status: 400,
    };
  }

  if (token.attempts >= MAX_OTP_ATTEMPTS) {
    await db
      .delete(emailVerificationTokens)
      .where(eq(emailVerificationTokens.id, token.id));
    return {
      ok: false,
      error: "Terlalu banyak percobaan salah. Silakan kirim ulang kode verifikasi baru.",
      status: 429,
    };
  }

  const expectedHash = hashOtp(normalizedEmail, cleanCode);
  if (!safeHexEqual(token.codeHash, expectedHash)) {
    const nextAttempts = token.attempts + 1;
    if (nextAttempts >= MAX_OTP_ATTEMPTS) {
      await db
        .delete(emailVerificationTokens)
        .where(eq(emailVerificationTokens.id, token.id));
      return {
        ok: false,
        error: "Terlalu banyak percobaan salah. Kode telah dibatalkan, silakan minta kode baru.",
        status: 429,
      };
    }

    await db
      .update(emailVerificationTokens)
      .set({ attempts: nextAttempts })
      .where(eq(emailVerificationTokens.id, token.id));

    return {
      ok: false,
      error: `Kode verifikasi salah. Sisa percobaan: ${MAX_OTP_ATTEMPTS - nextAttempts} kali.`,
      status: 400,
    };
  }

  // Valid OTP: mark user email as verified and delete used token atomically
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ emailVerified: Date.now() })
      .where(eq(users.id, token.userId));
    await tx
      .delete(emailVerificationTokens)
      .where(eq(emailVerificationTokens.userId, token.userId));
  });

  return { ok: true, userId: token.userId };
}
