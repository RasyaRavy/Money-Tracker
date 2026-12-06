import { NextResponse } from "next/server";
import { seedDefaultCategoriesForUser } from "@/db";
import { verifyEmailOtp } from "@/lib/otp";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const ipLimit = await checkRateLimit(`verify-otp:ip:${ip}`, 12, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        {
          error: `Terlalu banyak percobaan verifikasi. Coba lagi dalam ${Math.ceil(ipLimit.retryAfterSeconds / 60)} menit.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(ipLimit.retryAfterSeconds) },
        }
      );
    }

    const body = await request.json().catch(() => null);
    const email = String(body?.email ?? "").trim().toLowerCase();
    const code = String(body?.code ?? "").trim();

    if (!email || !code) {
      return NextResponse.json(
        { error: "Email dan kode verifikasi wajib diisi." },
        { status: 400 }
      );
    }

    const result = await verifyEmailOtp(email, code);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    await seedDefaultCategoriesForUser(result.userId);

    return NextResponse.json({
      ok: true,
      verified: true,
      message: "Email berhasil diverifikasi. Akun Anda kini aktif.",
    });
  } catch (err) {
    console.error("Verify email error:", err);
    return NextResponse.json(
      { error: "Gagal memverifikasi kode. Silakan coba lagi." },
      { status: 500 }
    );
  }
}
