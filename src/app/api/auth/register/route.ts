import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { validateRealEmail } from "@/lib/email-validation";
import { isEmailMailerConfigured, sendVerificationOtpEmail } from "@/lib/mailer";
import { issueVerificationOtp } from "@/lib/otp";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { validatePasswordStrength } from "@/lib/validators";

const BCRYPT_COST = 12;

export async function POST(request: Request) {
  try {
    // 1. Require email verification service so bogus/unowned emails can never register
    if (!isEmailMailerConfigured()) {
      return NextResponse.json(
        {
          error:
            "Pendaftaran email memerlukan verifikasi OTP yang belum aktif. Silakan daftar menggunakan akun Google yang sudah terverifikasi.",
          code: "EMAIL_VERIFICATION_UNAVAILABLE",
        },
        { status: 503 }
      );
    }

    // 2. Rate limit by client IP (max 5 registration attempts / 15 min)
    const ip = getClientIp(request);
    const ipLimit = await checkRateLimit(`register:ip:${ip}`, 5, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        {
          error: `Terlalu banyak percobaan pendaftaran. Coba lagi dalam ${Math.ceil(ipLimit.retryAfterSeconds / 60)} menit.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(ipLimit.retryAfterSeconds) },
        }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Permintaan tidak valid." },
        { status: 400 }
      );
    }

    const name = String(body.name ?? "").trim();
    const rawEmail = String(body.email ?? "");
    const password = String(body.password ?? "");

    if (name.length < 2 || name.length > 80) {
      return NextResponse.json(
        { error: "Nama lengkap harus antara 2 hingga 80 karakter." },
        { status: 400 }
      );
    }

    const passwordError = validatePasswordStrength(password);
    if (passwordError) {
      return NextResponse.json({ error: passwordError }, { status: 400 });
    }

    // 3. Strict email validation + disposable domain block + real-time DNS MX check
    const emailValidation = await validateRealEmail(rawEmail);
    if (!emailValidation.valid) {
      return NextResponse.json(
        { error: emailValidation.error || "Alamat email tidak valid." },
        { status: 400 }
      );
    }

    const email = emailValidation.normalizedEmail;

    // 4. Rate limit per email address (max 3 / 15 min)
    const emailLimit = await checkRateLimit(
      `register:email:${email}`,
      3,
      15 * 60 * 1000
    );
    if (!emailLimit.allowed) {
      return NextResponse.json(
        {
          error: `Terlalu banyak permintaan kode untuk email ini. Coba lagi dalam ${emailLimit.retryAfterSeconds} detik.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(emailLimit.retryAfterSeconds) },
        }
      );
    }

    const db = getDb();
    const existing = await db
      .select({
        id: users.id,
        emailVerified: users.emailVerified,
        provider: users.provider,
      })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    let userId: string;

    if (existing.length > 0) {
      if (existing[0].emailVerified) {
        return NextResponse.json(
          {
            error:
              "Alamat email ini sudah terdaftar. Silakan masuk dengan akun Anda.",
          },
          { status: 409 }
        );
      }

      // Existing account was NEVER verified: allow legitimate owner to overwrite pending registration and verify via OTP
      userId = existing[0].id;
      await db
        .update(users)
        .set({
          name,
          passwordHash,
          provider: "credentials",
        })
        .where(eq(users.id, userId));
    } else {
      userId = `usr_${crypto.randomUUID()}`;
      await db.insert(users).values({
        id: userId,
        email,
        name,
        image: null,
        passwordHash,
        provider: "credentials",
        emailVerified: null,
        createdAt: Date.now(),
      });
    }

    const otpCode = await issueVerificationOtp(userId, email);
    await sendVerificationOtpEmail({ to: email, name, code: otpCode });

    return NextResponse.json(
      {
        ok: true,
        requiresVerification: true,
        email,
        message:
          "Kode verifikasi 6 digit telah dikirim ke email Anda. Periksa kotak masuk atau folder spam.",
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Register error:", err);
    return NextResponse.json(
      { error: "Gagal memproses pendaftaran. Silakan coba beberapa saat lagi." },
      { status: 500 }
    );
  }
}
