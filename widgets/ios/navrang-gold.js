// Navrang Jewellers — Market widget for iOS (Scriptable)
//
// HOW TO USE
// 1. Install the free "Scriptable" app from the App Store.
// 2. Open Scriptable, tap +, paste this whole file, name it "Navrang Market".
// 3. Long-press your home screen -> + -> Scriptable -> add a Small or Medium widget.
// 4. Long-press the widget -> Edit Widget -> Script: Navrang Market.
//
// Reads the public feed your website already serves. No login, nothing to host.
// Shows the shop's 10g gold rate plus the market figures (gold spot USD,
// USD/INR, silver 999 and chorsa per kg) when the feed provides them.
// The source refreshes every 5 minutes; iOS decides when to redraw.

const RATES_URL = "https://navrangjewellers.co.in/api/rates";
const BRAND = new Color("#5C0E1B");
const GOLD = new Color("#B8860B");
const MUTED = new Color("#8A8078");
const GREEN = new Color("#1F7A45");
const RED = new Color("#B3261E");

function num(value) {
  const n = Number(value);
  return isFinite(n) ? n : null;
}

function inr(value) {
  const n = num(value);
  if (n === null) return "—";
  return n.toLocaleString("en-IN", { maximumFractionDigits: 0 });
}

function usd(value) {
  const n = num(value);
  if (n === null) return "—";
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function timeAgo(iso) {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (!isFinite(then)) return "";
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

async function loadFeed() {
  const req = new Request(RATES_URL);
  req.timeoutInterval = 20;
  try {
    const data = await req.loadJSON();
    if (!data || !data.rates) throw new Error("bad payload");
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

// label on the left, value on the right, optional colour for the value
function row(parent, label, value, valueColor) {
  const line = parent.addStack();
  line.layoutHorizontally();
  line.centerAlignContent();

  const left = line.addText(label);
  left.font = Font.systemFont(12);
  left.textColor = MUTED;
  left.lineLimit = 1;

  line.addSpacer();

  const right = line.addText(value);
  right.font = Font.boldSystemFont(14);
  right.textColor = valueColor || BRAND;
  right.lineLimit = 1;
}

function trendColour(item) {
  const change = num(item && item.net_change);
  if (change === null || change === 0) return BRAND;
  return change > 0 ? GREEN : RED;
}

async function build() {
  const widget = new ListWidget();
  widget.backgroundColor = Color.white();
  widget.setPadding(14, 16, 14, 16);
  widget.url = "https://navrangjewellers.co.in/";

  const family = config.widgetFamily || "medium";
  const wide = family !== "small";

  // header
  const header = widget.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();
  const title = header.addText("NAVRANG");
  title.font = Font.boldSystemFont(11);
  title.textColor = GOLD;
  header.addSpacer();

  const feed = await loadFeed();

  if (!feed.ok) {
    const stamp = header.addText("offline");
    stamp.font = Font.systemFont(10);
    stamp.textColor = MUTED;

    widget.addSpacer(10);
    const err = widget.addText("Rates unavailable");
    err.font = Font.systemFont(13);
    err.textColor = MUTED;
    widget.addSpacer(4);
    const hint = widget.addText("Tap to open the site");
    hint.font = Font.systemFont(10);
    hint.textColor = MUTED;
    return widget;
  }

  const { rates, updated_at, stale, market } = feed.data;
  const m = market || {};

  const flag = header.addText(stale ? "stale" : "live");
  flag.font = Font.systemFont(10);
  flag.textColor = stale ? MUTED : GOLD;

  widget.addSpacer(8);

  // shop rate
  row(widget, "Gold 10g", `₹${inr(rates["10g"] && rates["10g"].ltp)}`);

  // market figures
  if (m["GOLD$"]) {
    widget.addSpacer(4);
    row(widget, "Gold $/oz", `$${usd(m["GOLD$"].ltp)}`, trendColour(m["GOLD$"]));
  }
  if (m["$"]) {
    widget.addSpacer(4);
    row(widget, "USD/INR", `₹${usd(m["$"].ltp)}`, trendColour(m["$"]));
  }

  if (wide) {
    if (m["1k999"]) {
      widget.addSpacer(4);
      row(widget, "Silver 999/kg", `₹${inr(m["1k999"].ltp)}`);
    }
    if (m["1k-98.2"]) {
      widget.addSpacer(4);
      row(widget, "Chorsa/kg", `₹${inr(m["1k-98.2"].ltp)}`);
    }
  }

  widget.addSpacer();

  const footer = widget.addStack();
  footer.layoutHorizontally();
  const when = footer.addText(timeAgo(updated_at));
  when.font = Font.systemFont(9);
  when.textColor = MUTED;

  return widget;
}

const widget = await build();

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}

Script.complete();