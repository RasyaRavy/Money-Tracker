import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { budgets, categories } from "@/db/schema";
import { requireAuthUser } from "@/lib/api-auth";
import { isValidAmount, isValidYearMonth, MAX_AMOUNT_IDR } from "@/lib/validators";

export async function PUT(request: Request) {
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

    const month = String(body.month ?? "").trim();
    const categoryId = String(body.categoryId ?? "").trim();
    const amount = Math.round(Number(body.amount ?? 0));

    if (!isValidYearMonth(month) || !categoryId) {
      return NextResponse.json(
        { error: "Bulan atau target kategori tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();

    // Verify category ownership & type when not setting overall TOTAL budget
    if (categoryId !== "TOTAL") {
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

      if (catCheck.length === 0 || catCheck[0].type !== "expense") {
        return NextResponse.json(
          { error: "Kategori pengeluaran tidak valid atau tidak ditemukan." },
          { status: 400 }
        );
      }
    }

    const recordId = `${authResult.userId}_${month}_${categoryId}`;

    if (!Number.isFinite(amount) || amount <= 0) {
      await db
        .delete(budgets)
        .where(
          and(
            eq(budgets.userId, authResult.userId),
            eq(budgets.month, month),
            eq(budgets.categoryId, categoryId)
          )
        );
      return NextResponse.json({ ok: true, deleted: true });
    }

    if (!isValidAmount(amount)) {
      return NextResponse.json(
        {
          error: `Nominal anggaran melebihi batas maksimum Rp ${MAX_AMOUNT_IDR.toLocaleString("id-ID")}.`,
        },
        { status: 400 }
      );
    }

    const updatedAt = Date.now();
    await db
      .insert(budgets)
      .values({
        id: recordId,
        userId: authResult.userId,
        month,
        categoryId,
        amount,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: [budgets.userId, budgets.month, budgets.categoryId],
        set: { amount, updatedAt },
      });

    return NextResponse.json({
      budget: {
        id: recordId,
        month,
        categoryId,
        amount,
        updatedAt,
      },
    });
  } catch (err) {
    console.error("PUT /api/budgets error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan anggaran bulanan." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const authResult = await requireAuthUser();
  if ("response" in authResult) return authResult.response;

  try {
    const { searchParams } = new URL(request.url);
    const month = String(searchParams.get("month") ?? "").trim();
    const categoryId = String(searchParams.get("categoryId") ?? "").trim();

    if (!isValidYearMonth(month) || !categoryId) {
      return NextResponse.json(
        { error: "Parameter month dan categoryId tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    await db
      .delete(budgets)
      .where(
        and(
          eq(budgets.userId, authResult.userId),
          eq(budgets.month, month),
          eq(budgets.categoryId, categoryId)
        )
      );

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/budgets error:", err);
    return NextResponse.json(
      { error: "Gagal menghapus batas anggaran." },
      { status: 500 }
    );
  }
}
