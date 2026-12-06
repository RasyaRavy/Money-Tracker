import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { auth } from "@/auth";
import { getDb } from "@/db";
import { users } from "@/db/schema";

export async function requireAuthUser(): Promise<
  | { userId: string; email: string; name: string; image: string | null }
  | { response: NextResponse }
> {
  const session = await auth();
  if (!session?.user?.id) {
    return {
      response: NextResponse.json(
        { error: "Sesi belum aktif. Silakan masuk terlebih dahulu." },
        { status: 401 }
      ),
    };
  }

  const db = getDb();
  const found = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      image: users.image,
      emailVerified: users.emailVerified,
    })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);

  const dbUser = found[0];
  if (!dbUser || !dbUser.emailVerified) {
    return {
      response: NextResponse.json(
        { error: "Sesi tidak valid atau akun belum terverifikasi. Silakan masuk kembali." },
        { status: 401 }
      ),
    };
  }

  return {
    userId: dbUser.id,
    email: dbUser.email,
    name: dbUser.name,
    image: dbUser.image ?? null,
  };
}
