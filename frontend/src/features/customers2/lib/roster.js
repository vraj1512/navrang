/**
 * Printable household roster, built as a standalone HTML document.
 *
 * Printed rather than generated as a PDF file so the browser can offer
 * "Save as PDF" as well as a real printer, and so names in any script use the
 * device's own fonts instead of a bundled one.
 */
import { REASON_LABEL } from './households';
import { openPrintDocument } from '../../../utils/printDocument';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPES[char]);

function memberLine(member, index) {
  const place = [member.village, member.city].filter(Boolean).join(', ');
  return `<tr>
    <td class="n">${index + 1}</td>
    <td><strong>${escapeHtml(member.name)}</strong>${member.father_name ? `<span class="rel">${escapeHtml(member.father_name)}</span>` : ''}</td>
    <td class="ph">${escapeHtml(member.contact || '')}</td>
    <td class="pl">${escapeHtml(place || member.address || '')}</td>
  </tr>`;
}

function groupBlock(group) {
  const [first, ...rest] = group.members;
  const heading = first?.name ? escapeHtml(first.name) : 'Group';
  return `<section class="block">
    <header>
      <span class="tick" aria-hidden="true"></span>
      <span class="code">${escapeHtml(group.code)}</span>
      <span class="why">${escapeHtml(REASON_LABEL[group.reason] || group.reason)}</span>
      <span class="who">${heading}${rest.length ? ` +${rest.length}` : ''}</span>
      <span class="size">${group.members.length} people</span>
    </header>
    <table>${group.members.map(memberLine).join('')}</table>
  </section>`;
}

/**
 * @param {object} options
 * @param {Array} options.groups   output of groupHouseholds
 * @param {object} options.stats   output of groupHouseholds
 * @param {string} options.title   filter summary, e.g. "All customers · Junagadh"
 */
export function buildRosterHtml({ groups = [], stats = {}, title = 'All customers', generatedAt = new Date() }) {
  const multi = groups.filter((group) => group.members.length > 1);
  const single = groups.filter((group) => group.members.length === 1);
  const stamp = generatedAt.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Customer roster</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 18px 16px 64px; font: 11px/1.45 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #1F1612; }
  h1 { margin: 0; font-size: 19px; letter-spacing: -0.01em; }
  .sub { margin-top: 2px; color: #6B5A4B; font-size: 11px; }
  .meta { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 10px 0 16px; padding: 8px 10px; border: 1px solid #E0D4BF; border-radius: 8px; background: #FBF8F1; }
  h2 { margin: 20px 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #6B1A27; }
  .block { border: 1px solid #D8CDBB; border-radius: 8px; margin-bottom: 8px; padding: 6px 8px; break-inside: avoid; page-break-inside: avoid; }
  .block header { display: flex; align-items: center; gap: 7px; margin-bottom: 4px; }
  .tick { width: 13px; height: 13px; border: 1.5px solid #6B5A4B; border-radius: 3px; flex: none; }
  .code { font: 600 10px/1 ui-monospace, Menlo, monospace; background: #F0E8D6; border-radius: 4px; padding: 2px 5px; }
  .why { font-size: 10px; color: #6B5A4B; }
  .who { font-weight: 700; margin-left: auto; }
  .size { font-size: 10px; color: #8A7460; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 2px 4px; vertical-align: top; }
  td.n { width: 14px; color: #8A7460; }
  .rel { display: block; font-size: 10px; color: #6B5A4B; }
  td.ph { width: 92px; font-family: ui-monospace, Menlo, monospace; font-size: 10px; }
  td.pl { width: 34%; color: #4A3B30; }
  .singles { columns: 2; column-gap: 14px; }
  .single { break-inside: avoid; page-break-inside: avoid; display: flex; gap: 6px; align-items: baseline; padding: 2px 0; }
  .single .tick { width: 11px; height: 11px; }
  .single .nm { font-weight: 600; }
  .single .ph { font-family: ui-monospace, Menlo, monospace; font-size: 10px; color: #4A3B30; }
  footer { margin-top: 18px; border-top: 1px solid #E0D4BF; padding-top: 6px; font-size: 10px; color: #6B5A4B; }
  .toolbar { position: fixed; right: 12px; bottom: 12px; display: flex; gap: 8px; }
  .toolbar button { font: 600 12px/1 inherit; padding: 10px 14px; border-radius: 999px; border: 1px solid #6B1A27; background: #6B1A27; color: #fff; cursor: pointer; }
  .toolbar button.ghost { background: #fff; color: #6B1A27; }
  @media print { .toolbar { display: none; } body { padding: 0; } }
</style>
</head>
<body>
  <h1>Customer roster</h1>
  <div class="sub">Grouped for household review. Tick a box to circle a group you want to join.</div>
  <div class="meta">
    <span><strong>${escapeHtml(title)}</strong></span>
    <span>${Number(stats.total || 0)} customers</span>
    <span>${Number(stats.groups || 0)} groups</span>
    <span>${Number(multi.length)} to review</span>
    <span>${Number(single.length)} individuals</span>
    <span>${escapeHtml(stamp)}</span>
  </div>
  ${multi.length ? `<h2>Household candidates</h2>${multi.map(groupBlock).join('')}` : ''}
  ${single.length ? `<h2>Individuals</h2><div class="singles">${single.map((group) => {
    const person = group.members[0];
    return `<div class="single"><span class="tick" aria-hidden="true"></span><span class="nm">${escapeHtml(person.name)}</span><span class="ph">${escapeHtml(person.contact || '')}</span></div>`;
  }).join('')}</div>` : ''}
  <footer>Navrang Jewellers · roster generated from the customer directory · ${escapeHtml(stamp)}</footer>
  <div class="toolbar">
    <button type="button" onclick="window.print()">Print</button>
    <button type="button" class="ghost" onclick="history.length > 1 ? history.back() : window.close()">Back</button>
  </div>
</body>
</html>`;
}

export function openRoster(html) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  // openPrintDocument, not window.open: an installed iOS PWA has no tabs and
  // window.open silently returns null there, so the tap would look ignored.
  openPrintDocument(url);
  // Revoking would break the opened tab in some browsers; one blob per print is cheap.
  // shortcut: blob is never revoked, upgrade if a session prints dozens of times.
  return url;
}