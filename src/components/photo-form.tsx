"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import type { FormAction } from "@/lib/form-state";
import { ActionForm } from "./form";
import { Icon } from "./icons";
import { SECONDARY } from "./looks";

/** A phone photo is often 5 MB. Making it smaller here saves mobile data. The server checks it in any case. */
const shrink = (longest: number) => async (form: FormData): Promise<FormData> => {
  const file = form.get("photo");
  if (!(file instanceof File) || file.size === 0) return form;
  try {
    const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, longest / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#ffffff"; // behind see-through pictures
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (small && small.size < file.size) form.set("photo", new File([small], "photo.jpg", { type: "image/jpeg" }));
  } catch {
    // Send it as it is; the server says if it cannot be read.
  }
  return form;
};
const goods = shrink(1600);
export const paper = shrink(2400); // small writing must stay readable

export function PhotoField({ label, hint }: { label: string; hint: string }) {
  const t = useTranslations("challans");
  const id = useId();
  const [chosen, setChosen] = useState("");
  return (
    // The browser writes its own words on a file field, in its own language. So the label is the button.
    <div className="relative grid gap-1">
      <input
        id={id} type="file" name="photo" accept="image/jpeg,image/png,image/webp" aria-describedby={`${id}-hint`} className="peer sr-only"
        onChange={(event) => setChosen(event.target.files?.[0]?.name ?? "")}
      />
      <label htmlFor={id} className={`${SECONDARY} cursor-pointer border-dashed peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2`}><Icon name="camera" />{label}</label>
      {chosen && <p className="wrap-anywhere">{t("photoChosen", { name: chosen })}</p>}
      <p id={`${id}-hint`} className="text-ink-soft">{hint}</p>
    </div>
  );
}

/** Adds a photo to a challan or an inward entry. "field" is the name of its id. */
export function PhotoForm({ action, field, id, hint }: { action: FormAction; field: "challanId" | "receiptId"; id: string; hint: string }) {
  const t = useTranslations("challans");
  const [round, setRound] = useState(0); // a new field after saving, so the old file name is gone
  return (
    <div onReset={() => setRound((n) => n + 1)}>
      <ActionForm action={action} submit={t("addPhoto")} look={SECONDARY} clear prepare={goods}>
        <input type="hidden" name={field} value={id} />
        <PhotoField key={round} label={t("choosePhoto")} hint={hint} />
      </ActionForm>
    </div>
  );
}
