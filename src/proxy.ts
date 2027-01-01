// Adds the rule that the browser runs only our own scripts. If someone ever gets a script into a page, for example
// through a name, the browser refuses it. Each page gets a new random number, and only scripts with that number run.
import { randomBytes } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";

/** "development" needs more, because Next.js and React explain mistakes in the browser then. */
export function contentPolicy(nonce: string, development: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' ${development ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'",
    // The reminder button posts to us, and our answer leads to WhatsApp. The browser checks each step of that way.
    "form-action 'self' https://wa.me https://*.whatsapp.com",
  ].join("; ");
}

export function proxy(request: NextRequest) {
  const policy = contentPolicy(randomBytes(16).toString("base64"), process.env.NODE_ENV === "development");
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy); // Next.js reads the number from here and puts it on its scripts
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [{
    // Pages only. Not for files: a PDF viewer of a browser needs its own scripts and styles.
    source: "/((?!_next/|api/|photos/|reports/lists/|icon\\.svg|.*/(?:pdf|file|form)$).*)",
    // A browser shows a whole page only without these two. The rest is data for a page that has the rule already.
    missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "next-action" }],
  }],
};
