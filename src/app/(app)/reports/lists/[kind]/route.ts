import { notFound, redirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import { fromElsewhere, giveWorkbook } from "@/lib/xlsx/give";
import { READERS, requireMember } from "@/modules/auth/current";
import { listFile, LISTS } from "@/modules/excel/files";

/** All items or job workers, in the layout of the import. */
export async function GET(request: Request, { params }: RouteContext<"/reports/lists/[kind]">) {
  const me = await requireMember(READERS);
  const { kind: typed } = await params;
  const kind = LISTS.find((name) => name === typed);
  if (!kind) notFound();
  if (fromElsewhere(request)) redirect("/reports");
  return giveWorkbook(`looplog-${kind.replaceAll("_", "-")}`, await listFile(me, kind, await getLocale()));
}
