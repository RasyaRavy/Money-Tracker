import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { isEmailMailerConfigured, sendVerificationOtpEmail } from "@/lib/mailer";
import { issueVerificationOtp } from "@/lib/otp";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    if (!isEmailMailerConfigured()) {
      return NextResponse.json(
        { error: "Layanan verifikasi email sedang tidak tersedia." },
        { status: 503 }
      );
    }

    const ip = getClientIp(request);
    const ipLimit = await checkRateLimit(`resend-otp:ip:${ip}`, 5, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        {
          error: `Terlalu banyak permintaan kirim ulang kode. Coba lagi dalam ${ipLimit.retryAfterSeconds} detik.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(ipLimit.retryAfterSeconds) },
        }
      );
    }

    const body = await request.json().catch(() => null);
    const email = String(body?.email ?? "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return NextResponse.json(
        { error: "Masukkan alamat email yang valid." },
        { status: 400 }
      );
    }

    // 60-second cooldown per email
    const cooldown = await checkRateLimit(`resend-otp:email:${email}`, 1, 60 * 1000);
    if (!cooldown.allowed) {
      return NextResponse.json(
        {
          error: `Tunggu ${cooldown.retryAfterSeconds} detik sebelum meminta kode baru.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(cooldown.retryAfterSeconds) },
        }
      );
    }

    const db = getDb();
    const found = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        emailVerified: users.emailVerified,
      })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    const user = found[0];
    if (user && !user.emailVerified) {
      const code = await issueVerificationOtp(user.id, user.email);
      await sendVerificationOtpEmail({
        to: user.email,
        name: user.name,
        code,
      });
    }

    // Generic response to prevent email enumeration
    return NextResponse.json({
      ok: true,
      message:
        "Jika email tersebut terdaftar dan belum terverifikasi, kode OTP baru telah dikirim.",
    });
  } catch (err) {
    console.error("Resend OTP error:", err);
    return NextResponse.json(
      { error: "Gagal mengirim ulang kode verifikasi." },
      { status: 500 }
    );
  }
}
