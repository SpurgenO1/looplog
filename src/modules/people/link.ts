import { getTranslations } from "next-intl/server";
import { appUrl } from "@/modules/auth/current";
import type { InviteReady } from "@/modules/auth/invites";

export type ReadyLink = { name: string; link: string; whatsapp: string };

/**
 * The code sits after "#". Browsers never send that part to a server, so it
 * does not appear in server logs or in WhatsApp's link previews.
 */
export async function readyLink(ready: InviteReady, companyName: string): Promise<ReadyLink> {
  const link = `${await appUrl()}/invite#${ready.code}`;
  const [en, ta] = await Promise.all((["en", "ta"] as const).map((locale) => getTranslations({ locale, namespace: "inviteReady" })));
  const message = [ta!("message", { company: companyName }), en!("message", { company: companyName }), link].join("\n\n");
  return { name: ready.name, link, whatsapp: `https://wa.me/${ready.phone.replace("+", "")}?text=${encodeURIComponent(message)}` };
}
