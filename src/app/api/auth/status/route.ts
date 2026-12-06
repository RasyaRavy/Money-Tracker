import { NextResponse } from "next/server";
import { auth, isGoogleAuthConfigured } from "@/auth";
import { isEmailMailerConfigured } from "@/lib/mailer";

export async function GET() {
  const session = await auth();
  return NextResponse.json({
    authenticated: Boolean(session?.user?.id),
    googleEnabled: isGoogleAuthConfigured,
    emailRegistrationEnabled: isEmailMailerConfigured(),
  });
}
