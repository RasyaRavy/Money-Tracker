import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { categories, transactions } from "@/db/schema";
import { requireAuthUser } from "@/lib/api-auth";
import { isValidAmount, isValidCalendarDate, MAX_AMOUNT_IDR } from "@/lib/validators";

export async function POST(request: Request) {
  const authResult = await requireAuthUser();
  if ("response" in authResult) return authResult.response;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Permintaan tidak valid." },
        { status: 400 }
      );
    }

    const amount = Math.round(Number(body.amount ?? 0));
    const type =
      body.type === "income"
        ? "income"
        : body.type === "expense"
          ? "expense"
          : null;
    const categoryId = String(body.categoryId ?? "").trim();
    const date = String(body.date ?? "").trim();
    const note = String(body.note ?? "").trim().slice(0, 120);

    if (!isValidAmount(amount)) {
      return NextResponse.json(
        {
          error: `Nominal harus lebih dari Rp 0 dan tidak melebihi Rp ${MAX_AMOUNT_IDR.toLocaleString("id-ID")}.`,
        },
        { status: 400 }
      );
    }
    if (!type) {
      return NextResponse.json(
        { error: "Tipe transaksi tidak valid." },
        { status: 400 }
      );
    }
    if (!isValidCalendarDate(date)) {
      return NextResponse.json(
        { error: "Tanggal tidak valid (gunakan format YYYY-MM-DD)." },
        { status: 400 }
      );
    }

    const db = getDb();
    const catCheck = await db
      .select({ id: categories.id, type: categories.type })
      .from(categories)
      .where(
        and(
          eq(categories.id, categoryId),
          eq(categories.userId, authResult.userId)
        )
      )
      .limit(1);

    if (catCheck.length === 0) {
      return NextResponse.json(
        { error: "Kategori tidak ditemukan." },
        { status: 400 }
      );
    }

    if (catCheck[0].type !== type) {
      return NextResponse.json(
        { error: "Kategori tidak sesuai dengan jenis transaksi (pemasukan/pengeluaran)." },
        { status: 400 }
      );
    }

    const newTx = {
      id: `tx_${crypto.randomUUID()}`,
      userId: authResult.userId,
      amount,
      type,
      categoryId,
      date,
      note,
      createdAt: Date.now(),
    };

    await db.insert(transactions).values(newTx);

    return NextResponse.json({ transaction: newTx }, { status: 201 });
  } catch (err) {
    console.error("POST /api/transactions error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan transaksi." },
      { status: 500 }
    );
  }
}
