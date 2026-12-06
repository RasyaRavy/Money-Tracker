import { promises as dns } from "node:dns";

const STRICT_EMAIL_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

// Common disposable, temporary, throwaway, and reserved/dummy email domains
const BLOCKED_EMAIL_DOMAINS = new Set<string>([
  // Reserved RFC 2606 / dummy test domains
  "example.com",
  "example.net",
  "example.org",
  "example.edu",
  "test.com",
  "test.net",
  "test.org",
  "test.id",
  "localhost",
  "invalid",
  "local",
  "bodong.com",
  "fake.com",
  "dummy.com",
  "asdf.com",
  "qwerty.com",
  "mail.test",
  // Popular disposable / temp-mail services
  "mailinator.com",
  "mailinator2.com",
  "mailinater.com",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
  "cool.fr.nf",
  "jetable.fr.nf",
  "courriel.fr.nf",
  "moncourrier.fr.nf",
  "monemail.fr.nf",
  "monmail.fr.nf",
  "10minutemail.com",
  "10minutemail.net",
  "10minutemail.org",
  "10minemail.com",
  "tempmail.com",
  "temp-mail.org",
  "temp-mail.io",
  "tempmail.net",
  "tempmail.plus",
  "tempmailo.com",
  "tempail.com",
  "tmpmail.org",
  "tmpmail.net",
  "guerrillamail.com",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamail.biz",
  "guerrillamail.de",
  "guerrillamail.info",
  "guerrillamailblock.com",
  "grr.la",
  "sharklasers.com",
  "spam4.me",
  "pokemail.net",
  "trashmail.com",
  "trashmail.net",
  "trashmail.org",
  "trashmail.me",
  "trash-mail.com",
  "dispostable.com",
  "throwawaymail.com",
  "throwaway.email",
  "getnada.com",
  "nada.email",
  "nada.ltd",
  "maildrop.cc",
  "fakeinbox.com",
  "fakemail.net",
  "mohmal.com",
  "mohmal.im",
  "mohmal.in",
  "minutemail.com",
  "mailnesia.com",
  "mytemp.email",
  "emailondeck.com",
  "burnermail.io",
  "mailcatch.com",
  "mintemail.com",
  "getairmail.com",
  "dropmail.me",
  "harakirimail.com",
  "inboxbear.com",
  "discard.email",
  "spambog.com",
  "spamgourmet.com",
  "mailtemp.net",
  "crazymailing.com",
  "incognitomail.org",
  "anonymbox.com",
  "binkmail.com",
  "bobmail.info",
  "deadaddress.com",
  "e4ward.com",
  "filzmail.com",
  "haltospam.com",
  "jetable.org",
  "koszmail.pl",
  "meltmail.com",
  "mt2015.com",
  "mytrashmail.com",
  "no-spam.ws",
  "owlpic.com",
  "pookmail.com",
  "quickinbox.com",
  "rcpt.at",
  "safetymail.info",
  "spambox.us",
  "spamfree24.org",
  "spamhole.com",
  "tempinbox.com",
  "tempmailer.com",
  "thankyou2010.com",
  "trash2009.com",
  "wegwerfmail.de",
  "wegwerfmail.net",
  "wegwerfmail.org",
  "wh4f.org",
  "mail7.io",
  "internxt.com",
  "tmailor.com",
]);

function isBlockedDomain(domain: string): boolean {
  if (BLOCKED_EMAIL_DOMAINS.has(domain)) return true;
  // Also block subdomains of blocked disposable domains
  for (const blocked of BLOCKED_EMAIL_DOMAINS) {
    if (domain.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

async function resolveMxWithTimeout(domain: string, timeoutMs = 4000) {
  return new Promise<Awaited<ReturnType<typeof dns.resolveMx>>>(
    (resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("DNS_TIMEOUT"));
      }, timeoutMs);

      dns
        .resolveMx(domain)
        .then((records) => {
          clearTimeout(timer);
          resolve(records);
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    }
  );
}

export interface EmailValidationResult {
  valid: boolean;
  normalizedEmail: string;
  error?: string;
}

export async function validateRealEmail(
  rawEmail: string
): Promise<EmailValidationResult> {
  const normalizedEmail = String(rawEmail ?? "").trim().toLowerCase();

  if (!normalizedEmail || normalizedEmail.length > 254) {
    return {
      valid: false,
      normalizedEmail,
      error: "Masukkan alamat email yang valid.",
    };
  }

  if (!STRICT_EMAIL_REGEX.test(normalizedEmail)) {
    return {
      valid: false,
      normalizedEmail,
      error: "Format alamat email tidak valid.",
    };
  }

  const [localPart, domain] = normalizedEmail.split("@");
  if (
    !localPart ||
    !domain ||
    localPart.startsWith(".") ||
    localPart.endsWith(".") ||
    localPart.includes("..") ||
    domain.includes("..") ||
    domain.length > 253
  ) {
    return {
      valid: false,
      normalizedEmail,
      error: "Format alamat email tidak valid.",
    };
  }

  const tld = domain.split(".").pop() ?? "";
  if (tld.length < 2 || !/^[a-z]+$/i.test(tld)) {
    return {
      valid: false,
      normalizedEmail,
      error: "Domain email tidak valid.",
    };
  }

  if (isBlockedDomain(domain)) {
    return {
      valid: false,
      normalizedEmail,
      error:
        "Email sementara (disposable) atau domain tidak valid tidak diperbolehkan. Gunakan email pribadi aktif.",
    };
  }

  // Real-time DNS MX record verification to reject nonexistent or non-mail domains
  try {
    const mxRecords = await resolveMxWithTimeout(domain, 4000);
    const hasValidMx =
      Array.isArray(mxRecords) &&
      mxRecords.some((r) => Boolean(r.exchange && r.exchange.trim() !== ""));

    if (!hasValidMx) {
      return {
        valid: false,
        normalizedEmail,
        error:
          "Domain email tidak dapat menerima surat elektronik (tidak ditemukan server MX aktif).",
      };
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (
      code === "ENOTFOUND" ||
      code === "ENODATA" ||
      code === "ESERVFAIL" ||
      code === "EREFUSED"
    ) {
      return {
        valid: false,
        normalizedEmail,
        error:
          "Domain email tidak ditemukan atau tidak aktif. Periksa kembali alamat email Anda.",
      };
    }
    // Fail closed on DNS lookup error during registration so fake domains cannot slip through
    return {
      valid: false,
      normalizedEmail,
      error:
        "Gagal memverifikasi domain email. Pastikan Anda menggunakan alamat email aktif yang benar.",
    };
  }

  return { valid: true, normalizedEmail };
}
