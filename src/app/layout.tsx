import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { LanguageSwitch } from "@/components/language-switch";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app");
  return { title: t("name"), description: t("tagline") };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations("app");
  return (
    <html lang={await getLocale()}>
      <body className="font-sans antialiased">
        <NextIntlClientProvider>
          <header className="border-b border-rule">
            <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-2">
              <span className="text-lg font-bold">{t("name")}</span>
              <LanguageSwitch />
            </div>
          </header>
          <main className="mx-auto max-w-3xl px-4 py-8">{children}</main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
