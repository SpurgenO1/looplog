"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { ActionForm } from "@/components/form";
import { SECONDARY } from "@/components/looks";
import { storePhoto } from "../actions";

const LONGEST = 1600;

/** A phone photo is often 5 MB. Making it smaller here saves mobile data. The server checks it in any case. */
async function shrink(form: FormData): Promise<FormData> {
  const file = form.get("photo");
  if (!(file instanceof File) || file.size === 0) return form;
  try {
    const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, LONGEST / Math.max(picture.width, picture.height));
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
}

export function PhotoForm({ challanId, hint }: { challanId: string; hint: string }) {
  const t = useTranslations("challans");
  const id = useId();
  const [chosen, setChosen] = useState("");
  return (
    <div onReset={() => setChosen("")}><ActionForm action={storePhoto} submit={t("addPhoto")} look={SECONDARY} clear prepare={shrink}>
      <input type="hidden" name="challanId" value={challanId} />
      {/* The browser writes its own words on a file field, in its own language. So the label is the button. */}
      <div className="relative grid gap-1">
        <input
          id={id} type="file" name="photo" accept="image/jpeg,image/png,image/webp" aria-describedby={`${id}-hint`} className="peer sr-only"
          onChange={(event) => setChosen(event.target.files?.[0]?.name ?? "")}
        />
        <label htmlFor={id} className={`${SECONDARY} cursor-pointer border-dashed peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2`}>{t("choosePhoto")}</label>
        {chosen && <p className="wrap-anywhere">{t("photoChosen", { name: chosen })}</p>}
        <p id={`${id}-hint`} className="text-ink-soft">{hint}</p>
      </div>
    </ActionForm></div>
  );
}
