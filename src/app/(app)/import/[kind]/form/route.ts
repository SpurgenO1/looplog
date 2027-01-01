import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { giveWorkbook } from "@/lib/xlsx/give";
import { requireMember, STAFF } from "@/modules/auth/current";
import { importForm } from "@/modules/excel/files";
import { kindOf } from "@/modules/excel/layout";

/** An empty form with this company's units, items and job workers to choose from. */
export async function GET(_request: Request, { params }: RouteContext<"/import/[kind]/form">) {
  const me = await requireMember(STAFF);
  const kind = kindOf((await params).kind);
  if (!kind) notFound();
  return giveWorkbook(`looplog-${kind.replaceAll("_", "-")}`, await importForm(me, kind, await getLocale()));
}
