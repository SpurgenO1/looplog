import { databaseIsSafe } from "@/lib/db";

export const dynamic = "force-dynamic";

/** For setup and monitoring. Says only yes or no, never why. */
export async function GET() {
  const ok = await databaseIsSafe().catch((error: unknown) => {
    console.error("Health check failed", error);
    return false;
  });
  return Response.json({ ok }, { status: ok ? 200 : 503 });
}
