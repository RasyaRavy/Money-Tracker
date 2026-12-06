import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { rateLimits } from "@/db/schema";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "unknown";
}

/**
 * Serverless-safe PostgreSQL fixed-window rate limiter.
 * Works consistently across Vercel lambda instances and cold starts.
 */
export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<RateLimitResult> {
  const now = Date.now();
  const nextResetAt = now + windowMs;

  try {
    const db = getDb();
    const result = await db
      .insert(rateLimits)
      .values({
        key,
        count: 1,
        resetAt: nextResetAt,
      })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: sql`CASE WHEN ${rateLimits.resetAt} <= ${now} THEN 1 ELSE ${rateLimits.count} + 1 END`,
          resetAt: sql`CASE WHEN ${rateLimits.resetAt} <= ${now} THEN ${nextResetAt} ELSE ${rateLimits.resetAt} END`,
        },
      })
      .returning({
        count: rateLimits.count,
        resetAt: rateLimits.resetAt,
      });

    const row = result[0];
    const currentCount = row?.count ?? 1;
    const resetAt = row?.resetAt ?? nextResetAt;
    const allowed = currentCount <= maxRequests;
    const remaining = Math.max(0, maxRequests - currentCount);
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));

    return { allowed, remaining, retryAfterSeconds };
  } catch (err) {
    console.error("Rate limiter error:", err);
    // Do not crash normal users if transient DB error happens on rate limit check
    return { allowed: true, remaining: 1, retryAfterSeconds: 0 };
  }
}
