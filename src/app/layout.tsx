import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { Loop } from "@/components/icons";
import { LanguageSwitch } from "@/components/language-switch";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app");
  return { title: t("name"), description: t("tagline") };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#15243a" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations("app");
  return (
    <html lang={await getLocale()}>
      <body className="font-sans antialiased">
        <NextIntlClientProvider>
          <header className="bg-ink text-paper">
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-2">
              <span className="flex items-center gap-2 text-lg font-bold tracking-wide"><Loop />{t("name")}</span>
              <LanguageSwitch />
            </div>
            {/* The copies of a challan book. */}
            <div aria-hidden="true" className="grid h-1 grid-cols-3"><span className="bg-copy-yellow" /><span className="bg-copy-pink" /><span className="bg-copy-green" /></div>
          </header>
          <main className="mx-auto max-w-5xl px-4 pt-5 pb-10">{children}</main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
