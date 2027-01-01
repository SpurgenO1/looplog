"use client";

import { useRouter } from "next/navigation";
import { Icon } from "@/components/icons";

/**
 * A plain form that opens WhatsApp in another window, so no browser blocks it as a pop-up.
 * When the person comes back, the page is read again and shows the reminder.
 */
export function RemindForm({ jobWorkerId, label, look }: { jobWorkerId: string; label: string; look: string }) {
  const router = useRouter();
  const waitForReturn = () => {
    const back = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", back);
      router.refresh();
    };
    document.addEventListener("visibilitychange", back);
  };
  return (
    <form action="/alerts/remind" method="post" target="_blank" rel="noopener" onSubmit={waitForReturn} className="grid">
      <input type="hidden" name="jobWorkerId" value={jobWorkerId} />
      <button className={`${look} sm:justify-self-start`}><Icon name="message" />{label}</button>
    </form>
  );
}
