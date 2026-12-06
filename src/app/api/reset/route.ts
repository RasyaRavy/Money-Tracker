import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, seedDefaultCategoriesForUser } from "@/db";
import { budgets, categories, transactions } from "@/db/schema";
import { requireAuthUser } from "@/lib/api-auth";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST(request: Request) {
  const authResult = await requireAuthUser();
  if ("response" in authResult) return authResult.response;

  try {
    const limit = await checkRateLimit(
      `reset:user:${authResult.userId}`,
      3,
      15 * 60 * 1000
    );
    if (!limit.allowed) {
      return NextResponse.json(
        {
          error: `Terlalu banyak permintaan reset data. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
        },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    if (body?.confirm !== "HAPUS_SEMUA_DATA") {
      return NextResponse.json(
        { error: "Konfirmasi penghapusan data tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    await db.transaction(async (tx) => {
      await tx
        .delete(transactions)
        .where(eq(transactions.userId, authResult.userId));
      await tx.delete(budgets).where(eq(budgets.userId, authResult.userId));
      await tx
        .delete(categories)
        .where(eq(categories.userId, authResult.userId));
    });

    await seedDefaultCategoriesForUser(authResult.userId);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("POST /api/reset error:", err);
    return NextResponse.json(
      { error: "Gagal mengosongkan data buku kas." },
      { status: 500 }
    );
  }
}
