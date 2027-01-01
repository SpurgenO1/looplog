import { useTranslations } from "next-intl";

export function PhotoGrid({ photos, under }: { photos: { id: string }[]; /** For example a button that removes it. */ under?: (photo: { id: string }, n: number) => React.ReactNode }) {
  const t = useTranslations("challans");
  if (photos.length === 0) return <p className="mt-2 text-ink-soft">{t("noPhotos")}</p>;
  return (
    <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
      {photos.map((photo, i) => (
        <li key={photo.id} className="grid gap-2">
          <a href={`/photos/${photo.id}`} target="_blank">
            {/* eslint-disable-next-line @next/next/no-img-element -- private: next/image would fetch it without the login */}
            <img src={`/photos/${photo.id}`} alt={t("photo", { n: i + 1 })} loading="lazy" className="aspect-square w-full rounded-xl border border-rule object-cover" />
          </a>
          {under?.(photo, i + 1)}
        </li>
      ))}
    </ul>
  );
}
