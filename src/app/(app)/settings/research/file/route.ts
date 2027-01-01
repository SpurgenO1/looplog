import { redirect } from "next/navigation";
import { fromElsewhere } from "@/lib/xlsx/give";
import { OWNER_ONLY, requireMember } from "@/modules/auth/current";
import { researchFile } from "@/modules/research";

/** Without names, and only when an owner allowed it. */
export async function GET(request: Request) {
  const me = await requireMember(OWNER_ONLY);
  const file = fromElsewhere(request) ? null : await researchFile(me);
  if (!file) redirect("/settings/research");
  return new Response(JSON.stringify(file, null, 1), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store", "Content-Disposition": 'attachment; filename="looplog-research.json"' },
  });
}
