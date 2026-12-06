import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { categories } from "@/db/schema";
import { requireAuthUser } from "@/lib/api-auth";
import { sanitizeCategoryIcon, sanitizeHexColor } from "@/lib/validators";

const MAX_CATEGORIES_PER_USER = 100;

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

    const name = String(body.name ?? "").trim().slice(0, 40);
    const type =
      body.type === "income"
        ? "income"
        : body.type === "expense"
          ? "expense"
          : null;
    const icon = sanitizeCategoryIcon(body.icon);
    const color = sanitizeHexColor(body.color);

    if (!name || !type) {
      return NextResponse.json(
        { error: "Nama dan jenis kategori wajib diisi." },
        { status: 400 }
      );
    }

    const db = getDb();
    const existingAll = await db
      .select()
      .from(categories)
      .where(eq(categories.userId, authResult.userId));

    if (existingAll.length >= MAX_CATEGORIES_PER_USER) {
      return NextResponse.json(
        {
          error: `Batas maksimum ${MAX_CATEGORIES_PER_USER} kategori telah tercapai.`,
        },
        { status: 400 }
      );
    }

    const dup = existingAll.some(
      (c) => c.type === type && c.name.toLowerCase() === name.toLowerCase()
    );
    if (dup) {
      return NextResponse.json(
        { error: `Kategori "${name}" sudah ada pada jenis transaksi ini.` },
        { status: 409 }
      );
    }

    const newCat = {
      id: `cat_${type}_${crypto.randomUUID().slice(0, 12)}`,
      userId: authResult.userId,
      name,
      type,
      icon,
      color,
      isDefault: false,
      createdAt: Date.now(),
    };

    await db.insert(categories).values(newCat);

    return NextResponse.json({ category: newCat }, { status: 201 });
  } catch (err) {
    console.error("POST /api/categories error:", err);
    return NextResponse.json(
      { error: "Gagal menambah kategori." },
      { status: 500 }
    );
  }
}
