import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, seedDefaultCategoriesForUser } from "@/db";
import { categories, transactions } from "@/db/schema";
import { requireAuthUser } from "@/lib/api-auth";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  isValidAmount,
  isValidCalendarDate,
  MAX_IMPORT_CSV_ROWS,
} from "@/lib/validators";
import type { TransactionType } from "@/lib/types";

interface ImportRowInput {
  date: string;
  type: TransactionType;
  categoryName: string;
  amount: number;
  note: string;
}

export async function POST(request: Request) {
  const authResult = await requireAuthUser();
  if ("response" in authResult) return authResult.response;

  try {
    const limit = await checkRateLimit(
      `import-csv:user:${authResult.userId}`,
      10,
      15 * 60 * 1000
    );
    if (!limit.allowed) {
      return NextResponse.json(
        {
          error: `Terlalu banyak permintaan impor CSV. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSeconds) },
        }
      );
    }

    const body = await request.json().catch(() => null);
    const rows: ImportRowInput[] = Array.isArray(body?.rows) ? body.rows : [];

    if (rows.length === 0) {
      return NextResponse.json(
        { error: "Tidak ada baris transaksi valid untuk diimpor." },
        { status: 400 }
      );
    }

    if (rows.length > MAX_IMPORT_CSV_ROWS) {
      return NextResponse.json(
        {
          error: `Maksimal ${MAX_IMPORT_CSV_ROWS} baris transaksi per sekali impor CSV.`,
        },
        { status: 400 }
      );
    }

    const db = getDb();
    await seedDefaultCategoriesForUser(authResult.userId);

    const existingCats = await db
      .select()
      .from(categories)
      .where(eq(categories.userId, authResult.userId));

    const catByKey = new Map<string, string>();
    for (const c of existingCats) {
      catByKey.set(`${c.type}:${c.name.toLowerCase()}`, c.id);
    }

    const newCategories: {
      id: string;
      userId: string;
      name: string;
      type: string;
      icon: string;
      color: string;
      isDefault: boolean;
      createdAt: number;
    }[] = [];

    const createdCategories: string[] = [];
    const txValues: {
      id: string;
      userId: string;
      amount: number;
      type: string;
      categoryId: string;
      date: string;
      note: string;
      createdAt: number;
    }[] = [];

    const baseNow = Date.now();

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r || typeof r !== "object") continue;

      const type: TransactionType | null =
        r.type === "income"
          ? "income"
          : r.type === "expense"
            ? "expense"
            : null;
      const dateStr = String(r.date ?? "").trim();
      const amount = Math.round(Number(r.amount) || 0);

      // Strict server-side validation for every row
      if (!type || !isValidCalendarDate(dateStr) || !isValidAmount(amount)) {
        continue;
      }

      const catName =
        String(r.categoryName || "Lainnya")
          .trim()
          .slice(0, 40) || "Lainnya";
      const key = `${type}:${catName.toLowerCase()}`;

      let catId = catByKey.get(key);
      if (!catId) {
        catId = `cat_${type}_${crypto.randomUUID().slice(0, 12)}`;
        catByKey.set(key, catId);
        createdCategories.push(catName);
        newCategories.push({
          id: catId,
          userId: authResult.userId,
          name: catName,
          type,
          icon: type === "income" ? "Coins" : "CircleEllipsis",
          color: type === "income" ? "#059669" : "#e11d48",
          isDefault: false,
          createdAt: baseNow + i,
        });
      }

      txValues.push({
        id: `tx_${crypto.randomUUID()}`,
        userId: authResult.userId,
        amount,
        type,
        categoryId: catId,
        date: dateStr,
        note: String(r.note ?? "").trim().slice(0, 120),
        createdAt: baseNow + i,
      });
    }

    if (txValues.length === 0) {
      return NextResponse.json(
        { error: "Tidak ada baris valid yang lolos validasi server." },
        { status: 400 }
      );
    }

    await db.transaction(async (tx) => {
      if (newCategories.length > 0) {
        await tx.insert(categories).values(newCategories);
      }
      await tx.insert(transactions).values(txValues);
    });

    return NextResponse.json({
      importedCount: txValues.length,
      createdCategories,
    });
  } catch (err) {
    console.error("POST /api/import-csv error:", err);
    return NextResponse.json(
      { error: "Gagal mengimpor data CSV." },
      { status: 500 }
    );
  }
}
