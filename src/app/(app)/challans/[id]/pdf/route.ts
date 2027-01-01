import { notFound } from "next/navigation";
import { isId } from "@/lib/form";
import { printPdf } from "@/lib/pdf";
import { appUrl, EVERYONE, requireMember } from "@/modules/auth/current";
import { challanPaper } from "@/modules/challan/paper";
import { readChallan } from "@/modules/challan/read";

/** The printed challan. A draft has none: it has no number, and nothing was sent. Goods from before LOOPLOG are on the old paper. */
export async function GET(_request: Request, { params }: RouteContext<"/challans/[id]/pdf">) {
  const me = await requireMember(EVERYONE);
  const { id } = await params;
  const challan = isId(id) ? await readChallan(me, id) : null;
  if (!challan?.number || challan.source === "OPENING") notFound();
  const pdf = await printPdf(challanPaper(challan, `${await appUrl()}/q/${challan.qrToken}`));
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf", "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${challan.number.replaceAll("/", "-")}.pdf"`,
    },
  });
}
