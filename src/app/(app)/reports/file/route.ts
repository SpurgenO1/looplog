import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import { writeDay } from "@/lib/dates";
import { fromElsewhere, giveWorkbook } from "@/lib/xlsx/give";
import { READERS, requireMember } from "@/modules/auth/current";
import { reportFile } from "@/modules/report/file";
import { periodInAddress, readPeriod } from "@/modules/report/period";

/** The report as an Excel file. The activity log keeps who took it. */
export async function GET(request: Request) {
  const me = await requireMember(READERS);
  const { period } = readPeriod(Object.fromEntries(new URL(request.url).searchParams));
  if (fromElsewhere(request)) redirect(`/reports?${periodInAddress(period)}`);
  const file = await reportFile(me, period, await getLocale());
  if (file === "tooMuch") redirect(`/reports?${periodInAddress(period)}&problem=tooMuch`);
  return giveWorkbook(`looplog-report-${writeDay(period.from)}-to-${writeDay(period.to)}`, file);
}
