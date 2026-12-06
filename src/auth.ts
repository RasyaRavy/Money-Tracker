import NextAuth, { CredentialsSignin } from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb, seedDefaultCategoriesForUser } from "@/db";
import { users } from "@/db/schema";
import { checkRateLimit } from "@/lib/rate-limit";

const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;
const SHORT_SESSION_MS = 12 * 60 * 60 * 1000; // 12 jam jika "Ingat saya" tidak dicentang
const LONG_SESSION_MS = THIRTY_DAYS_SECONDS * 1000;

// Dummy bcrypt hash used to equalize timing when email does not exist
const DUMMY_BCRYPT_HASH =
  "$2b$12$C6UzMDM.H6dfI/f/IKxGhu6pS8T9x8X1Y8m/E1yY0Y0Y0Y0Y0Y0Y2";

class EmailNotVerifiedError extends CredentialsSignin {
  code = "EMAIL_NOT_VERIFIED";
}

class RateLimitExceededError extends CredentialsSignin {
  code = "RATE_LIMITED";
}

export const isGoogleAuthConfigured = Boolean(
  process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET
);

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  secret: process.env.AUTH_SECRET,
  session: {
    strategy: "jwt",
    maxAge: THIRTY_DAYS_SECONDS,
  },
  pages: {
    signIn: "/login",
  },
  providers: [
    ...(isGoogleAuthConfigured
      ? [
          Google({
            clientId: process.env.AUTH_GOOGLE_ID!,
            clientSecret: process.env.AUTH_GOOGLE_SECRET!,
          }),
        ]
      : []),
    Credentials({
      name: "Email & Kata Sandi",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Kata Sandi", type: "password" },
        rememberMe: { label: "Ingat saya", type: "text" },
      },
      async authorize(credentials) {
        const rawEmail = String(credentials?.email ?? "").trim().toLowerCase();
        const rawPassword = String(credentials?.password ?? "");
        const rememberMe = String(credentials?.rememberMe ?? "true") !== "false";

        if (!rawEmail || !rawPassword || rawEmail.length > 254 || rawPassword.length > 72) {
          return null;
        }

        // Brute-force protection per email address (max 10 attempts / 15 min)
        const limit = await checkRateLimit(
          `login:email:${rawEmail}`,
          10,
          15 * 60 * 1000
        );
        if (!limit.allowed) {
          throw new RateLimitExceededError();
        }

        const db = getDb();
        const found = await db
          .select()
          .from(users)
          .where(eq(users.email, rawEmail))
          .limit(1);

        const user = found[0];
        if (!user || !user.passwordHash) {
          // Equalize response timing to hinder email enumeration
          await bcrypt.compare(rawPassword, DUMMY_BCRYPT_HASH);
          return null;
        }

        const isValid = await bcrypt.compare(rawPassword, user.passwordHash);
        if (!isValid) return null;

        // Block login for unverified email accounts (only revealed after valid password)
        if (!user.emailVerified) {
          throw new EmailNotVerifiedError();
        }

        await seedDefaultCategoriesForUser(user.id);

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
          rememberMe,
        } as {
          id: string;
          email: string;
          name: string;
          image: string | null;
          rememberMe: boolean;
        };
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "google") {
        // Strictly require Google to confirm the email address is verified
        const googleProfile = profile as { email_verified?: boolean } | undefined;
        if (!user.email || googleProfile?.email_verified !== true) {
          return false;
        }

        const normalizedEmail = user.email.trim().toLowerCase();
        const db = getDb();
        const now = Date.now();

        const existing = await db
          .select()
          .from(users)
          .where(eq(users.email, normalizedEmail))
          .limit(1);

        let dbUserId: string;
        if (existing.length === 0) {
          dbUserId = `usr_${crypto.randomUUID()}`;
          await db.insert(users).values({
            id: dbUserId,
            email: normalizedEmail,
            name: user.name?.trim().slice(0, 80) || normalizedEmail.split("@")[0],
            image: user.image ?? null,
            passwordHash: null,
            provider: "google",
            emailVerified: now,
            createdAt: now,
          });
        } else {
          dbUserId = existing[0].id;
          // Pre-account takeover protection:
          // If a previous credentials registration was NEVER verified, wipe its passwordHash
          // so an attacker who pre-registered the victim's email cannot log in with their password.
          if (!existing[0].emailVerified) {
            await db
              .update(users)
              .set({
                name: user.name?.trim().slice(0, 80) || existing[0].name,
                image: user.image ?? existing[0].image,
                passwordHash: null,
                provider: "google",
                emailVerified: now,
              })
              .where(eq(users.id, dbUserId));
          } else if (user.name || user.image) {
            await db
              .update(users)
              .set({
                name: user.name?.trim().slice(0, 80) || existing[0].name,
                image: user.image ?? existing[0].image,
              })
              .where(eq(users.id, dbUserId));
          }
        }

        await seedDefaultCategoriesForUser(dbUserId);
        user.id = dbUserId;
      }
      return true;
    },
    async jwt({ token, user }) {
      if (user?.id) {
        token.userId = user.id;
        const rememberMe =
          (user as { rememberMe?: boolean }).rememberMe !== false;
        token.expiresAt =
          Date.now() + (rememberMe ? LONG_SESSION_MS : SHORT_SESSION_MS);
      }

      // Enforce custom session expiry (for unchecked "Ingat saya")
      if (typeof token.expiresAt === "number" && Date.now() > token.expiresAt) {
        return null;
      }

      return token;
    },
    async session({ session, token }) {
      if (!token?.userId) {
        return { ...session, user: undefined } as unknown as typeof session;
      }
      if (session.user) {
        session.user.id = String(token.userId);
      }
      return session;
    },
  },
});
