import { notFound } from "next/navigation";
import { isId } from "@/lib/form";
import { EVERYONE, requireMember } from "@/modules/auth/current";
import { readPhoto } from "@/modules/challan/photos";

/** Photos are private: the login is checked each time, and the database decides who may see which one. */
export async function GET(_request: Request, { params }: RouteContext<"/photos/[id]">) {
  const me = await requireMember(EVERYONE);
  const { id } = await params;
  const photo = isId(id) ? await readPhoto(me, id) : null;
  if (!photo) notFound();
  return new Response(new Uint8Array(photo), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
}
