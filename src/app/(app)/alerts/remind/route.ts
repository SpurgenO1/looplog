import { notFound } from "next/navigation";
import { id } from "@/lib/form";
import { appUrl, requireMember, STAFF } from "@/modules/auth/current";
import { openReminder } from "@/modules/reminder";

/** Writes the reminder down, then sends the browser to WhatsApp. The chat opens with the message typed in; a person presses send. */
export async function POST(request: Request) {
  const me = await requireMember(STAFF);
  // The login cookie is not sent from another website. This is a second lock on the same door.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return new Response(null, { status: 403 });
  const jobWorkerId = id(await request.formData(), "jobWorkerId");
  const opened = jobWorkerId ? await openReminder(me, jobWorkerId, await appUrl()) : "notFound";
  if (opened === "notFound") notFound();
  // The goods came back, or the number was removed, after the page was opened: show how it is now.
  const address = opened === "nothingToSend" ? `/pending/${jobWorkerId}` : opened.address;
  return new Response(null, { status: 303, headers: { Location: address, "Cache-Control": "no-store" } });
}
