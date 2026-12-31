// The printed challan. It has the details that Rule 55 of the CGST Rules lists,
// in three marked copies. Every label is in English and Tamil, because the same
// paper goes to the job worker, the transporter and the officer.
import Decimal from "decimal.js";
import { renderSVG } from "uqr";
import { showDay } from "@/i18n/time";
import { showQuantity, formatQuantity } from "@/lib/decimal";
import { Html, html } from "@/lib/html";
import en from "../../../messages/en.json";
import ta from "../../../messages/ta.json";
import type { ChallanView, Line, Party } from "./read";

const COPIES = ["ORIGINAL FOR CONSIGNEE", "DUPLICATE FOR TRANSPORTER", "TRIPLICATE FOR CONSIGNER"];

const STYLE = `
  @page { size: A4; margin: 12mm 12mm 15mm; @bottom-right { content: counter(page) " / " counter(pages); font: 8pt sans-serif } }
  * { box-sizing: border-box }
  body { margin: 0; color: #000; font: 10pt/1.4 "Noto Sans", "Noto Sans Tamil", "Nirmala UI", sans-serif }
  .copy { break-after: page } .copy:last-child { break-after: auto }
  .mark { text-align: right; font-weight: 700; font-size: 9pt }
  h1 { font-size: 15pt; line-height: 1.3; margin: 2mm 0 3mm; text-align: center }
  small { font-size: 8pt; color: #333; font-weight: 400 }
  .two { display: grid; grid-template-columns: 1fr 1fr; border: 1px solid #000 }
  .two > div { padding: 2.5mm } .two > div + div { border-left: 1px solid #000 }
  .big { font-size: 12pt; font-weight: 700 }
  p { margin: 0 }
  table { width: 100%; border-collapse: collapse; margin-top: 4mm }
  th, td { border: 1px solid #000; padding: 1.5mm 2mm; text-align: left; vertical-align: top; overflow-wrap: anywhere }
  th { font-size: 9pt; overflow-wrap: normal } tr { break-inside: avoid }
  .n { text-align: right; white-space: nowrap }
  .end { display: grid; grid-template-columns: 32mm 1fr 1fr; gap: 5mm; margin-top: 6mm; break-inside: avoid }
  .end svg { width: 30mm; height: 30mm; display: block }
  .sign { border-top: 1px solid #000; margin-top: 20mm; padding-top: 1mm }
  .cancelled { border: 3px solid #000; font-size: 16pt; font-weight: 700; text-align: center; margin-bottom: 3mm; padding: 1mm }`;

type Label = keyof typeof en.paper;
const both = (label: Label) => html`${en.paper[label]} <small lang="ta">${ta.paper[label]}</small>`;
const tamil = (words: string | null) => words && html`<br><span lang="ta">${words}</span>`;

const stateName = (code: string | null) => code && `${code} ${en.states[code as keyof typeof en.states] ?? ""}`;

const party = (label: Label, { name, address, stateCode, gstin }: Party) => html`<div>
  <p>${both(label)}</p><p class="big">${name}</p><p>${address}</p>
  ${stateCode && html`<p>${both("state")}: ${stateName(stateCode)}</p>`}
  <p>GSTIN: ${gstin ?? both("notRegistered")}</p></div>`;

const fact = (label: Label, value: string | null) => value && html`<p>${both(label)}: <b>${value}</b></p>`;

function row(line: Line, i: number) {
  const corrected = line.balance && !new Decimal(line.balance.sent).eq(line.quantity);
  return html`<tr><td>${i + 1}</td>
    <td><b>${line.name}</b>${tamil(line.nameTa)}<br><small>${line.itemCode}</small></td>
    <td>${line.hsn}</td><td>${line.process}${tamil(line.processTa)}</td>
    <td class="n"><b>${showQuantity(line.quantity)} ${line.unit}</b>${corrected && html`<br>${both("corrected")}<br><b>${showQuantity(line.balance!.sent)} ${line.unit}</b>`}</td>
    <td class="n">${line.taxableValue && formatQuantity(line.taxableValue, 2)}</td></tr>`;
}

/** A long challan needs its number on every page. The pattern keeps anything but a challan number out of the style. */
const numberOnEachPage = (number: string | null) =>
  number && /^[\w/-]+$/.test(number) && new Html(`@page { @bottom-left { content: "${number}"; font: 8pt sans-serif } }`);

export function challanPaper(challan: ChallanView, address: string): Html {
  const { from, to, lines } = challan;
  const day = (date: Date | null) => date && showDay("en", date);
  const values = lines.map((line) => line.taxableValue);
  const total = values.every((value) => value !== null) ? Decimal.sum(...(values as string[])) : null;
  const otherState = from.stateCode && to.stateCode && from.stateCode !== to.stateCode ? to.stateCode : null;
  const code = new Html(renderSVG(address, { border: 2 }));

  const copy = (mark: string) => html`<section class="copy">
    <p class="mark">${mark}</p>
    ${challan.status === "CANCELLED" && html`<p class="cancelled">${both("cancelled")}</p>`}
    <h1>${en.paper.title}<br><small lang="ta">${ta.paper.title}</small></h1>
    <div class="two">${party("from", from)}${party("to", to)}</div>
    <div class="two" style="border-top: 0">
      <div>${fact("number", challan.number)}${fact("date", day(challan.challanDate))}${fact("returnBy", day(challan.expectedReturnDate))}</div>
      <div>${fact("vehicle", challan.vehicleNumber)}${fact("placeOfSupply", stateName(otherState))}${challan.source === "SUPPLIER" && html`<p>${both("fromSupplier")}</p>`}</div>
    </div>
    <table><thead><tr><th>${both("line")}</th><th>${both("goods")}</th><th>HSN</th><th>${both("process")}</th><th class="n">${both("quantity")}</th><th class="n">${both("value")}</th></tr></thead>
      <tbody>${lines.map(row)}${total && html`<tr><td colspan="5" class="n">${both("total")}</td><td class="n"><b>${formatQuantity(total, 2)}</b></td></tr>`}</tbody></table>
    ${challan.notes && html`<p style="margin-top: 3mm">${both("notes")}: ${challan.notes}</p>`}
    <div class="end"><div>${code}<small>${en.paper.scan}<br><span lang="ta">${ta.paper.scan}</span></small></div>
      <p class="sign">${both("receivedBy")}</p><p class="sign">${both("signedFor")}<br><b>${from.name}</b></p></div>
  </section>`;
  return html`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${challan.number}</title><style>${new Html(STYLE)}${numberOnEachPage(challan.number)}</style></head><body>${COPIES.map(copy)}</body></html>`;
}
