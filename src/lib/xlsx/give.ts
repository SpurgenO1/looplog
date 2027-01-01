/** Sends a workbook to the browser, which saves it. "name" has only letters, digits and "-". */
export const giveWorkbook = (name: string, file: Buffer): Response =>
  new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="${name}.xlsx"`,
    },
  });

/** True when another website leads here. A download is written in the activity log, so only a person who looks at our own page may start one. */
export function fromElsewhere(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return site !== null && site !== "same-origin" && site !== "none";
}
