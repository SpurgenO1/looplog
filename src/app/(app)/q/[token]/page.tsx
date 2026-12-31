import { notFound, redirect } from "next/navigation";
import { EVERYONE, requireMember } from "@/modules/auth/current";
import { challanByCode } from "@/modules/challan/read";

/** Where the QR code on the paper leads. It only finds the challan: it needs a login and confirms nothing. */
export default async function QrPage({ params }: { params: Promise<{ token: string }> }) {
  const me = await requireMember(EVERYONE);
  const { token } = await params;
  const challan = /^[\w-]{24}$/.test(token) ? await challanByCode(me, token) : null;
  if (!challan) notFound();
  redirect(`/challans/${challan.id}`);
}
