"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/form";
import { paper, PhotoField } from "@/components/photo-form";
import { record } from "../actions";

/** Staff record a signed paper: its photo, and what it says. */
export function SignedForm({ children }: { children: React.ReactNode }) {
  const t = useTranslations("arrival");
  return (
    <ActionForm action={record} submit={t("saveRecord")} prepare={paper}>
      {children}
      <PhotoField label={t("chooseSigned")} hint={t("signedHint")} />
    </ActionForm>
  );
}
