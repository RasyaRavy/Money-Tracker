import nodemailer from "nodemailer";

export function isEmailMailerConfigured(): boolean {
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasSmtp = Boolean(
    process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim()
  );
  return hasResend || hasSmtp;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendVerificationOtpEmail(params: {
  to: string;
  name: string;
  code: string;
}): Promise<void> {
  const safeName = escapeHtml(params.name);
  const safeCode = escapeHtml(params.code);

  const subject = `${params.code} adalah kode verifikasi Money Tracker Anda`;
  const text = [
    `Halo ${params.name},`,
    "",
    `Kode verifikasi akun Money Tracker Anda adalah: ${params.code}`,
    "",
    "Kode ini berlaku selama 10 menit. Jangan bagikan kode ini kepada siapa pun.",
    "Jika Anda tidak merasa mendaftar di Money Tracker, abaikan email ini.",
  ].join("\n");

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #18181b; background: #fafaf9; border: 1px solid #e4e4e7; border-radius: 12px;">
      <div style="margin-bottom: 16px;">
        <strong style="font-size: 18px; color: #047857;">Money Tracker</strong>
      </div>
      <p style="font-size: 14px; line-height: 1.6; margin: 0 0 12px;">
        Halo <strong>${safeName}</strong>,
      </p>
      <p style="font-size: 14px; line-height: 1.6; margin: 0 0 20px; color: #52525b;">
        Gunakan kode 6 digit di bawah ini untuk memverifikasi alamat email dan mengaktifkan akun Money Tracker Anda:
      </p>
      <div style="background: #ffffff; border: 1px dashed #047857; border-radius: 10px; padding: 16px; text-align: center; margin-bottom: 20px;">
        <span style="font-family: 'Courier New', monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #047857;">
          ${safeCode}
        </span>
      </div>
      <p style="font-size: 12px; line-height: 1.5; color: #71717a; margin: 0;">
        Kode berlaku selama <strong>10 menit</strong>. Demi keamanan akun, jangan bagikan kode ini kepada siapa pun.
      </p>
    </div>
  `;

  // Option 1: Resend API
  if (process.env.RESEND_API_KEY?.trim()) {
    const from =
      process.env.EMAIL_FROM?.trim() || "Money Tracker <onboarding@resend.dev>";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject,
        text,
        html,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      console.error("Resend API error:", res.status, errBody);
      throw new Error("Gagal mengirim email verifikasi.");
    }
    return;
  }

  // Option 2: SMTP (defaults to Gmail SMTP if SMTP_HOST is omitted)
  if (process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim()) {
    const host = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
    const port = Number(process.env.SMTP_PORT || 465);
    const secure = port === 465;

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: {
        user: process.env.SMTP_USER.trim(),
        pass: process.env.SMTP_PASS.trim(),
      },
    });

    const from =
      process.env.EMAIL_FROM?.trim() ||
      `Money Tracker <${process.env.SMTP_USER.trim()}>`;

    await transporter.sendMail({
      from,
      to: params.to,
      subject,
      text,
      html,
    });
    return;
  }

  throw new Error("Layanan pengiriman email verifikasi belum dikonfigurasi.");
}
