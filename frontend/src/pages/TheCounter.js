import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import apiClient from '../utils/api';
import AppLayout from '../components/AppLayout';
import AISearch from '../components/AISearch';

/*
 * TheCounter — modern-luxe admin home ("The Counter").
 * Design system: DESIGN.md (warm cream + gold + wine). Styles are scoped under
 * `.tc-root` so the generic class names (.panel/.row/.btn/.stat/.hero) can never
 * collide with global CSS elsewhere in the app.
 *
 * IMPORTANT: this screen is READ-ONLY. It renders real data from the same
 * endpoints the old CommandCenter used. It never mutates any financial record.
 * Widgets with no backing endpoint (payment-mix, top-sale image, targets) are
 * deliberately omitted rather than shown with fabricated numbers.
 */

/* ── helpers ── */
const fmt = (n) => new Intl.NumberFormat('en-IN').format(Math.round(n || 0));
const initial = (s) => (s || '?').trim().charAt(0).toUpperCase();
const fmtTime = (d) => {
  try { return new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }); }
  catch { return ''; }
};
const timeAgo = (d) => {
  try {
    if (!d) return '';
    const t = new Date(d).getTime();
    if (!Number.isFinite(t)) return '';
    const diff = (Date.now() - t) / 60000;
    if (!Number.isFinite(diff)) return '';
    if (diff < 1) return 'just now';
    if (diff < 60) return `${Math.round(diff)}m ago`;
    if (diff < 1440) return `${Math.round(diff / 60)}h ago`;
    return `${Math.round(diff / 1440)}d ago`;
  } catch { return ''; }
};
const orderPct = (o) => {
  const items = Array.isArray(o?.items) ? o.items : [];
  if (!items.length) {
    // fall back to status-derived progress
    const s = (o?.status || '').toLowerCase();
    if (s === 'ready' || s === 'completed') return 100;
    if (s === 'in_progress') return 55;
    return 15;
  }
  const done = items.filter((i) => (i?.status || '').toLowerCase() === 'completed').length;
  return Math.round((done / items.length) * 100);
};

/* ── scoped styles ── */
const STYLES = `
.tc-root{
  --bg:#F7F4EF; --card:#FFFFFF; --card-2:#FBF8F1;
  --ink:#1F1612; --ink-soft:#5C4A3F; --ink-mute:#9A8674;
  --wine:#5C0E1B; --wine-soft:#7A1F2E;
  --gold:#B58A3A; --gold-deep:#7A591D; --gold-soft:#EBDCB6;
  --rule:#E7DCC6; --rule-soft:#F0E8D6; --red:#8A1414; --green:#1F6A3F;
  --sh:0 6px 20px rgba(60,40,20,.06);
  --sh-soft:0 4px 14px rgba(84,52,18,.06);
  --sh-wine:0 14px 34px rgba(92,14,27,.26);
  --ease:cubic-bezier(.22,1,.36,1);
  background:var(--bg); color:var(--ink); min-height:100vh;
  font-family:'Space Grotesk','Inter Tight',system-ui,sans-serif;
  -webkit-font-smoothing:antialiased;
  padding:8px 16px 40px;
}
.tc-root{font-family:'Inter Tight','Inter',system-ui,sans-serif;}
.tc-root *{box-sizing:border-box;}
.tc-root .mono{font-family:'JetBrains Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;}
.tc-root .lbl{font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:var(--ink-mute);font-weight:600;}
.tc-root .lbl.gold{color:var(--gold-deep);}
.tc-root .reveal{opacity:0;transform:translateY(14px);transition:opacity .5s var(--ease),transform .5s var(--ease);}
.tc-root.in .reveal{opacity:1;transform:none;}
@media (prefers-reduced-motion:reduce){.tc-root .reveal{opacity:1;transform:none;}}

/* header / greeting */
.tc-root .tc-head{padding:10px 2px 4px;}
.tc-root .tc-eyebrow{font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:var(--gold-deep);font-weight:600;}
.tc-root .display{font-family:'Fraunces',Georgia,'Times New Roman',serif;font-weight:500;font-size:32px;line-height:1.08;letter-spacing:-.01em;margin:10px 0 6px;color:var(--ink-mute);}
.tc-root .display .em{color:var(--ink);font-weight:600;}
.tc-root .head-rule{display:flex;align-items:center;gap:10px;margin:2px 0 10px;}
.tc-root .head-rule i{display:block;height:1px;width:64px;background:linear-gradient(90deg,var(--gold),rgba(181,138,58,0));}
.tc-root .head-rule b{color:var(--gold);font-size:9px;line-height:1;}
.tc-root .subgreet{font-size:13px;color:var(--ink-soft);margin-bottom:16px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.tc-root .subgreet .dotsep{color:var(--rule);}
.tc-root .firm-chip{font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:600;color:var(--wine);border:1px solid var(--rule);border-radius:6px;padding:2px 7px;letter-spacing:.06em;}
.tc-root .firm-chip.ie1{color:var(--gold-deep);border-color:var(--gold-soft);background:var(--gold-soft);}

/* hero */
.tc-root .hero{position:relative;overflow:hidden;border-radius:24px;background:linear-gradient(155deg,#6E1424 0%,var(--wine) 46%,#430A14 100%);color:#F3E6CC;box-shadow:var(--sh-wine);padding:22px 20px 20px;border:1px solid rgba(217,190,142,.28);}
.tc-root .hero::before{content:"";position:absolute;top:-40%;right:-20%;width:80%;height:120%;background:radial-gradient(circle at center,rgba(200,155,75,.4),rgba(181,138,58,0) 62%);pointer-events:none;}
.tc-root .hero::after{content:"";position:absolute;inset:0;border-radius:24px;background:linear-gradient(115deg,rgba(255,240,210,.09) 0%,rgba(255,240,210,0) 34%);pointer-events:none;}
.tc-root .hero>*{position:relative;z-index:1;}
.tc-root .hero .htop{display:flex;justify-content:space-between;align-items:center;}
.tc-root .hero .htop .lbl{color:#D9BE8E;}
.tc-root .hero .live{display:inline-flex;align-items:center;gap:6px;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#8FE0B0;font-weight:700;background:rgba(143,224,176,.12);padding:5px 10px;border-radius:999px;}
.tc-root .hero .live .dot{position:relative;width:6px;height:6px;border-radius:50%;background:#8FE0B0;}
/* Ring pulse on a pseudo-element with transform+opacity: box-shadow repaints
   the whole hero every frame, which janks the PWA on phones. */
.tc-root .hero .live .dot::after{content:"";position:absolute;inset:0;border-radius:50%;background:rgba(143,224,176,.5);opacity:0;animation:tcpulse 2s ease-out infinite;}
@keyframes tcpulse{0%{transform:scale(1);opacity:.6;}70%{transform:scale(3);opacity:0;}100%{transform:scale(3);opacity:0;}}
.tc-root .hero .big{font-family:'JetBrains Mono',monospace;font-weight:700;font-size:40px;line-height:1;letter-spacing:-.02em;color:#FFF7E8;margin:14px 0 6px;}
.tc-root .hero .big .cur{font-size:24px;color:var(--gold);margin-right:2px;}
.tc-root .hero .subline{font-size:12.5px;color:#D9C6A6;}
.tc-root .hero .subline b{color:#FFF7E8;font-weight:600;}
.tc-root .actions{display:flex;gap:11px;margin-top:20px;}
.tc-root .btn{font-family:inherit;font-weight:600;font-size:14.5px;border-radius:14px;padding:15px 18px;cursor:pointer;border:1.5px solid transparent;display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:52px;transition:background .2s var(--ease),transform .18s var(--ease),border-color .2s;}
.tc-root .btn svg{width:18px;height:18px;}
.tc-root .btn:active{transform:scale(.975);}
.tc-root .btn-gold{flex:1.3;background:linear-gradient(170deg,#D9B36A 0%,var(--gold) 55%,#9C7530 100%);color:#241608;box-shadow:0 1px 0 rgba(255,255,255,.45) inset,0 -1px 0 rgba(90,60,10,.35) inset,0 8px 18px rgba(150,110,40,.34);}
.tc-root .btn-gold:hover{background:linear-gradient(170deg,#E2BE76 0%,#C79A46 55%,#A87F35 100%);}
.tc-root .btn-ghost{flex:1;background:transparent;color:#F3E6CC;border-color:rgba(243,230,204,.35);}
.tc-root .btn-ghost:hover{background:rgba(243,230,204,.1);}
.tc-root .btn-outline{background:var(--card);color:var(--wine);border-color:var(--rule);}
.tc-root .btn-outline:hover{background:var(--card-2);border-color:var(--wine);}

/* stat tiles */
.tc-root .stats{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px;}
.tc-root .stat{position:relative;background:var(--card);border-radius:16px;box-shadow:var(--sh);padding:15px 15px 14px;border:1px solid var(--rule-soft);}
.tc-root .stat::before{content:"";position:absolute;top:0;left:14px;right:14px;height:2px;border-radius:0 0 2px 2px;background:linear-gradient(90deg,rgba(181,138,58,0),var(--gold) 30%,#D9B36A 50%,var(--gold) 70%,rgba(181,138,58,0));opacity:.75;}
.tc-root .stat .sh{display:flex;align-items:center;justify-content:space-between;margin-bottom:11px;}
.tc-root .stat .ic{width:34px;height:34px;border-radius:11px;flex:none;background:var(--gold-soft);color:var(--gold-deep);display:flex;align-items:center;justify-content:center;}
.tc-root .stat .ic svg{width:17px;height:17px;}
.tc-root .stat .val{font-family:'JetBrains Mono',monospace;font-weight:700;font-size:24px;line-height:1;color:var(--ink);white-space:nowrap;}
.tc-root .stat .val .cur{font-size:15px;color:var(--wine);}
.tc-root .stat .val.red{color:var(--red);}
.tc-root .stat .val.red .cur{color:var(--red);}
.tc-root .stat .cap{font-size:11px;color:var(--ink-mute);margin-top:7px;font-weight:500;}

/* gold rate strip */
.tc-root .rate-card{margin-top:12px;background:linear-gradient(120deg,var(--card) 55%,#FBF3DF 100%);border-radius:16px;box-shadow:var(--sh);padding:15px 18px;display:flex;align-items:center;gap:16px;border:1px solid var(--gold-soft);}
.tc-root .rate-card .rmain{display:flex;align-items:baseline;gap:8px;margin-top:5px;}
.tc-root .rate-card .rv{font-family:'JetBrains Mono',monospace;font-weight:700;font-size:20px;color:var(--ink);}
.tc-root .rate-card .rv small{font-size:11px;color:var(--ink-mute);font-weight:500;}
.tc-root .rate-card .rd{font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:600;}
.tc-root .rate-card .rd.up{color:var(--green);}
.tc-root .rate-card .rd.down{color:var(--red);}
.tc-root .rate-card .sep{width:1px;align-self:stretch;background:var(--rule);margin:3px 0;}
.tc-root .rate-card .updated{margin-left:auto;font-size:9.5px;color:var(--ink-mute);text-align:right;letter-spacing:.03em;line-height:1.5;}

/* alert bar */
.tc-root .alertbar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:12px;padding:14px 16px;border-radius:16px;background:#F4E9D3;border:1px solid var(--rule);font-size:12.5px;color:var(--ink-soft);}
.tc-root .alertbar .ai{color:var(--gold-deep);flex:none;display:flex;}
.tc-root .alertbar .ai svg{width:19px;height:19px;}
.tc-root .alertbar .lk{color:var(--wine);font-weight:600;cursor:pointer;text-decoration:none;}
.tc-root .alertbar .lk:hover{text-decoration:underline;}
.tc-root .alertbar .sep{color:var(--rule);}

/* panels */
.tc-root .panel{background:var(--card);border-radius:22px;box-shadow:var(--sh);margin-top:12px;overflow:hidden;border:1px solid var(--rule-soft);}
.tc-root .panel-h{display:flex;align-items:center;justify-content:space-between;padding:18px 20px 12px;}
.tc-root .panel-h h3{margin:0;font-family:'Fraunces',Georgia,serif;font-weight:600;font-size:18px;color:var(--ink);letter-spacing:0;}
.tc-root .panel-h .cnt{font-size:11.5px;color:var(--ink-mute);}
.tc-root .panel-h .cnt b{color:var(--ink);font-weight:600;}
.tc-root .panel-h .link{font-size:11px;letter-spacing:.08em;text-transform:uppercase;font-weight:600;color:var(--wine);background:var(--rule-soft);padding:7px 13px;border-radius:999px;cursor:pointer;border:0;}
.tc-root .panel-h .link:hover{background:var(--rule);}
.tc-root .panel-body{padding:0 16px 14px;}

/* gauge */
.tc-root .gauge-wrap{display:flex;align-items:center;gap:18px;padding:6px 4px 10px;}
.tc-root .gauge{position:relative;width:126px;height:126px;flex:none;}
.tc-root .gauge svg{width:100%;height:100%;display:block;}
.tc-root .gauge .center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;}
.tc-root .gauge .center .pct{font-family:'JetBrains Mono',monospace;font-weight:700;font-size:26px;color:var(--ink);}
.tc-root .gauge .center .pl{font-size:9px;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-mute);font-weight:600;}
.tc-root .gauge-meta .gm-big{font-family:'JetBrains Mono',monospace;font-weight:700;font-size:19px;color:var(--wine);}
.tc-root .gauge-meta .gm-sub{font-size:12px;color:var(--ink-soft);margin-top:4px;}
.tc-root .gauge-meta .gm-note{font-size:11px;color:var(--ink-mute);margin-top:10px;line-height:1.5;}

/* progress */
.tc-root .prog{padding:4px 4px;}
.tc-root .prog+.prog{margin-top:14px;}
.tc-root .prog .ph{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;gap:10px;}
.tc-root .prog .pn{font-weight:600;font-size:13px;color:var(--ink);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.tc-root .prog .pn small{color:var(--ink-mute);font-weight:500;font-size:11px;}
.tc-root .prog .pv{font-family:'JetBrains Mono',monospace;font-weight:600;font-size:12px;color:var(--gold-deep);flex:none;}
.tc-root .prog .track{height:10px;border-radius:6px;background:var(--rule-soft);overflow:hidden;}
.tc-root .prog .track i{display:block;height:100%;width:100%;border-radius:6px;background:linear-gradient(90deg,var(--gold-deep),var(--gold));transform-origin:left;transition:transform var(--motion-dur-slow) var(--motion-ease-in-out);}

/* rows */
.tc-root .row{display:flex;align-items:center;gap:13px;padding:12px 12px;border-radius:15px;cursor:pointer;border:1.5px solid transparent;transition:background .2s var(--ease),transform .18s var(--ease);user-select:none;}
.tc-root .row+.row{margin-top:2px;}
.tc-root .row:hover{background:var(--card-2);}
.tc-root .row:active{transform:scale(.99);}
.tc-root .avatar{width:42px;height:42px;border-radius:14px;flex:none;background:linear-gradient(150deg,#F2E7CD,#E7D6AE);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:16px;color:var(--wine);}
.tc-root .avatar.wine{background:var(--wine);color:var(--gold-soft);}
.tc-root .row .info{flex:1;min-width:0;}
.tc-root .row .info .top{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.tc-root .row .info .name{font-weight:600;font-size:14px;color:var(--ink);}
.tc-root .row .info .no{font-family:'JetBrains Mono',monospace;font-size:11px;color:var(--ink-mute);margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.tc-root .row .amt-wrap{text-align:right;flex:none;}
.tc-root .row .amt{font-family:'JetBrains Mono',monospace;font-weight:600;font-size:14px;color:var(--ink);}
.tc-root .row .amt.red{color:var(--red);}
.tc-root .tag{font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:600;padding:3px 7px;border-radius:6px;letter-spacing:.04em;text-transform:uppercase;border:1px solid var(--rule);white-space:nowrap;background:var(--bg);color:var(--ink-soft);}
.tc-root .tag.est{color:var(--gold-deep);background:var(--gold-soft);border-color:transparent;}
.tc-root .state{font-family:'JetBrains Mono',monospace;font-size:9.5px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;margin-top:4px;}
.tc-root .state.paid{color:var(--green);}
.tc-root .state.due{color:var(--red);}
.tc-root .state.est{color:var(--gold-deep);}

/* empty + skeleton */
.tc-root .empty{display:flex;flex-direction:column;align-items:center;text-align:center;padding:24px 16px 20px;color:var(--ink-mute);}
.tc-root .empty .ring{width:54px;height:54px;border-radius:50%;border:1.5px dashed var(--rule);display:flex;align-items:center;justify-content:center;color:var(--gold);margin-bottom:14px;}
.tc-root .empty .ring svg{width:24px;height:24px;}
.tc-root .empty .et{font-weight:700;font-size:15px;color:var(--ink-soft);}
.tc-root .empty .es{font-size:12px;margin-top:5px;}
.tc-root .skel-row{display:flex;align-items:center;gap:13px;padding:12px 12px;}
.tc-root .sk{position:relative;overflow:hidden;background:var(--rule-soft);border-radius:8px;}
/* Shimmer on a pseudo-element with transform, not background-position:
   background-position repaints every frame and janks the PWA on phones. */
.tc-root .sk::before{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent,#F6EFDD,transparent);transform:translateX(-100%);animation:tcshimmer 1.3s ease-in-out infinite;}
@keyframes tcshimmer{0%{transform:translateX(-100%);}100%{transform:translateX(100%);}}
.tc-root .sk.av{width:42px;height:42px;border-radius:14px;flex:none;}
.tc-root .sk.l1{height:12px;width:52%;}
.tc-root .sk.l2{height:10px;width:32%;margin-top:8px;}
.tc-root .sk.amt{height:13px;width:70px;}

/* layout grids (desktop) */
.tc-root .top-grid,.tc-root .mid-grid,.tc-root .lists-grid{display:block;}
@media (min-width:1024px){
  .tc-root{padding:12px 26px 40px;}
  .tc-root .display{font-size:38px;}
  .tc-root .top-grid{display:grid;grid-template-columns:1.15fr 1fr;gap:16px;align-items:stretch;}
  .tc-root .top-grid .stats{margin-top:0;height:100%;}
  .tc-root .top-grid .stat{display:flex;flex-direction:column;justify-content:center;}
  .tc-root .hero .big{font-size:38px;}
  .tc-root .mid-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;align-items:start;}
  .tc-root .mid-grid>*{margin-top:16px;}
  .tc-root .lists-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start;}
  .tc-root .lists-grid>*{margin-top:16px;}
}
/* off-screen cards skip paint — smoother scroll on phones */
.tc-root .panel,.tc-root .stat,.tc-root .rate-card{content-visibility:auto;contain-intrinsic-size:auto 160px;}
.tc-root button,.tc-root .row{ -webkit-tap-highlight-color:transparent;touch-action:manipulation; }

/* dark mode */
.tc-root.dark, html.dark .tc-root{
  --bg:#1A1310; --card:#241C18; --card-2:#2C221D;
  --ink:#F3E6CC; --ink-soft:#C4A882; --ink-mute:#8A7060;
  --rule:#3A2E26; --rule-soft:#2E2320;
  --sh:0 6px 20px rgba(0,0,0,.35); --sh-soft:0 4px 14px rgba(0,0,0,.25);
  --sh-wine:0 14px 34px rgba(92,14,27,.5);
}
html.dark .tc-root .tc-eyebrow, html.dark .tc-root .lbl.gold{color:#C89B4B;}
html.dark .tc-root .rate-card{background:linear-gradient(120deg,var(--card) 55%,#2E2416 100%);border-color:#4A3D2A;}
html.dark .tc-root .stat::before{opacity:.5;}
html.dark .tc-root .alertbar{background:#3A2F1D;border-color:#4A3D2A;color:#C4A882;}
html.dark .tc-root .alertbar .lk{color:#E8DCC8;}
html.dark .tc-root .firm-chip{color:#E8DCC8;border-color:#4A3D2A;}
html.dark .tc-root .avatar{background:linear-gradient(150deg,#3A2F1D,#4A3D2A);color:#E9D9B4;}
html.dark .tc-root .tag{background:#2C221D;color:#C4A882;border-color:#3A2E26;}
html.dark .tc-root .tag.est{background:#3A2F1D;color:#C89B4B;}
html.dark .tc-root .sk::before{background:linear-gradient(90deg,transparent,#3A2E26,transparent);}
html.dark .tc-root .panel-h .link{background:#2E2320;color:#E8DCC8;}
html.dark .tc-root .panel-h .link:hover{background:#3A2E26;}
html.dark .tc-root .qa-btn:hover{background:#3A2F1D;border-color:#C89B4B;color:#C89B4B;}
html.dark .tc-root .qa-btn svg{color:#C89B4B;}
html.dark .tc-root .pipe-btn.active{background:#7A1F2E;border-color:#7A1F2E;color:#F7EFDD;}

/* header actions row */
.tc-root .tc-hdr-row{display:flex;align-items:center;justify-content:space-between;padding:10px 2px 0;gap:10px;flex-wrap:wrap;}
.tc-root .tc-hdr-right{display:flex;align-items:center;gap:8px;flex:none;}
.tc-root .hdr-btn{width:38px;height:38px;border-radius:11px;border:1.5px solid var(--rule);background:var(--card);color:var(--ink-soft);display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:16px;transition:background .2s,border-color .2s;flex:none;}
.tc-root .hdr-btn:hover{background:var(--card-2);border-color:var(--ink-mute);color:var(--ink);}
.tc-root .hdr-btn svg{width:16px;height:16px;}

/* pipeline bar */
.tc-root .pipeline{display:flex;align-items:center;gap:8px;margin:12px 0 4px;}
/* Tabs scroll inside their own box. The scroll must NOT live on .pipeline:
   that let the pills spill out and paint under the weather/clock chips. */
.tc-root .pipe-tabs{display:flex;gap:6px;flex:1 1 auto;min-width:0;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;}
.tc-root .pipe-tabs::-webkit-scrollbar{display:none;}
.tc-root .pipe-btn{font-family:inherit;font-size:12px;font-weight:600;padding:8px 13px;border-radius:999px;border:1.5px solid var(--rule);background:var(--card);color:var(--ink-mute);cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:6px;transition:background .2s,border-color .2s,color .2s;flex:none;}
.tc-root .pipe-btn:hover{background:var(--card-2);color:var(--ink-soft);}
.tc-root .pipe-btn.active{background:var(--wine);color:#F3E6CC;border-color:var(--wine);}
.tc-root .pipe-badge{font-size:10px;font-weight:700;border-radius:999px;padding:1px 7px;min-width:18px;text-align:center;background:var(--gold);color:#241608;}
.tc-root .pipe-btn.active .pipe-badge{background:rgba(255,255,255,.25);color:#fff;}
.tc-root .pipe-right{display:flex;align-items:center;gap:10px;flex:none;margin-left:8px;}
.tc-root .pipe-weather,.tc-root .pipe-clock{font-size:12px;color:var(--ink-mute);white-space:nowrap;}

/* quick actions */
.tc-root .qa-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;padding:0 16px 18px;}
@media (min-width:640px){.tc-root .qa-grid{grid-template-columns:repeat(7,1fr);}}
.tc-root .qa-btn{font-family:inherit;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:16px 6px;border-radius:16px;border:1.5px solid var(--rule);background:var(--card-2);color:var(--ink-soft);cursor:pointer;font-size:11px;font-weight:600;letter-spacing:.04em;transition:background .2s,border-color .2s,color .2s,transform .18s;text-align:center;}
.tc-root .qa-btn:hover{background:var(--gold-soft);border-color:var(--gold);color:var(--gold-deep);}
.tc-root .qa-btn:active{transform:scale(.96);}
.tc-root .qa-btn svg{width:22px;height:22px;color:var(--wine);}
.tc-root .qa-btn:hover svg{color:var(--gold-deep);}
`;

/* ── small building blocks ── */
function SkelRows({ n = 3 }) {
  return (
    <div className="panel-body">
      {Array.from({ length: n }).map((_, i) => (
        <div className="skel-row" key={i}>
          <div className="sk av" />
          <div className="info"><div className="sk l1" /><div className="sk l2" /></div>
          <div className="sk amt" />
        </div>
      ))}
    </div>
  );
}

export default function TheCounter() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { currentFirmId } = useSecondFirm();

  const firm = currentFirmId || 'NJ';
  const firstName = (user?.full_name || user?.username || 'Admin').split(' ')[0];

  const [shown, setShown] = useState(false);
  const [loading, setLoading] = useState(true);
  const [greeting, setGreeting] = useState('Welcome');
  // One app-wide theme: localStorage 'darkMode' + html.dark, owned by App.js.
  // (The old private 'cc_theme' key made the Counter disagree with every other
  // page and left the sidebar light while the Counter was dark.)
  const [darkMode, setDarkMode] = useState(() => { try { return localStorage.getItem('darkMode') === 'true'; } catch { return false; } });
  const [clock, setClock] = useState('');
  const [weather, setWeather] = useState(null);

  const [todayStats, setTodayStats] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [goldRate, setGoldRate] = useState(null);
  const [activity, setActivity] = useState([]);
  const [estimates, setEstimates] = useState([]);
  const [orders, setOrders] = useState([]);
  const [orderMeta, setOrderMeta] = useState(null);
  const [invoices, setInvoices] = useState([]);

  useEffect(() => {
    const h = new Date().getHours();
    if (h >= 5 && h < 12) setGreeting('Good morning');
    else if (h >= 12 && h < 17) setGreeting('Good afternoon');
    else if (h >= 17 && h < 21) setGreeting('Good evening');
    else setGreeting('Good night');
  }, []);

  useEffect(() => {
    const id = setTimeout(() => setShown(true), 30);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
    tick();
    const id = setInterval(tick, 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    try { localStorage.setItem('darkMode', darkMode ? 'true' : 'false'); } catch {}
    document.documentElement.classList.toggle('dark', darkMode);
    window.dispatchEvent(new Event('navrang:theme-changed'));
  }, [darkMode]);

  useEffect(() => {
    const fetchWeather = async (lat, lon) => {
      try {
        const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&timezone=Asia%2FKolkata&forecast_days=1`);
        const d = await r.json();
        const temp = Math.round(d.current.temperature_2m);
        const code = d.current.weather_code;
        let icon;
        if (code === 0) icon = '☀️';
        else if (code <= 3) icon = '⛅';
        else if (code <= 48) icon = '🌫️';
        else if (code <= 67) icon = '🌧️';
        else if (code <= 77) icon = '❄️';
        else if (code <= 82) icon = '🌦️';
        else if (code <= 99) icon = '⛈️';
        else icon = '☁️';
        setWeather({ temp, icon });
      } catch {}
    };
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => fetchWeather(pos.coords.latitude, pos.coords.longitude),
        () => fetchWeather(21.5222, 70.4579),
        { timeout: 5000 }
      );
    } else {
      fetchWeather(21.5222, 70.4579);
    }
  }, []);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    const params = { firm_id: firm };
    const [statsR, metR, goldR, actR, estR, ordR, ordMetR, invR] = await Promise.allSettled([
      apiClient.get('/billing/today-stats', { params }),
      apiClient.get('/analytics/dashboard-metrics', { params }),
      apiClient.get('/gold-rates/today'),
      apiClient.get('/analytics/recent-activity', { params: { limit: 6 } }),
      apiClient.get('/invoices', { params: { status: 'Estimate', page_size: 4, page: 1, ...params } }),
      apiClient.get('/orders', { params: { status: 'in_progress,booked,ready', page_size: 5, page: 1, ...params } }),
      apiClient.get('/analytics/order-metrics', { params }),
      apiClient.get('/invoices', { params: { page_size: 5, page: 1, ...params } }),
    ]);
    if (statsR.status === 'fulfilled') setTodayStats(statsR.value.data);
    if (metR.status === 'fulfilled') setMetrics(metR.value.data);
    if (goldR.status === 'fulfilled') setGoldRate(goldR.value.data);
    if (actR.status === 'fulfilled') setActivity(actR.value.data?.activity || []);
    if (estR.status === 'fulfilled') {
      const d = estR.value.data;
      setEstimates(d?.invoices || d?.items || d?.data || []);
    }
    if (ordR.status === 'fulfilled') {
      const d = ordR.value.data;
      setOrders(d?.orders || d?.items || d?.data || []);
    }
    if (ordMetR.status === 'fulfilled') setOrderMeta(ordMetR.value.data);
    if (invR.status === 'fulfilled') {
      const d = invR.value.data;
      setInvoices(d?.invoices || d?.items || d?.data || []);
    }
    setLoading(false);
  }, [firm]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  /* derived */
  const todayAmount = todayStats?.today_amount || 0;
  const todayCount = todayStats?.today_count || 0;
  const todayFinalized = todayStats?.today_finalized || 0;
  const pendingCount = todayStats?.pending_estimates || 0;
  const cashPending = metrics?.total_cash_pending || 0;
  const finePending = metrics?.total_fine_pending || 0;
  const workshopCount = orderMeta?.in_progress != null
    ? (orderMeta.in_progress + (orderMeta.pending || 0))
    : orders.length;
  const rate22 = goldRate?.rate_22k || 0;
  const rate18 = goldRate?.rate_18k || 0;
  const goldChange = goldRate?.change_from_yesterday || 0;
  const goldUp = (goldRate?.trend || (goldChange >= 0 ? 'up' : 'down')) !== 'down';

  const finalizePct = todayCount > 0 ? Math.min(1, todayFinalized / todayCount) : 0;
  const gaugeArc = (264 * finalizePct).toFixed(1); // 264 = 270° of the r=56 circle (circumference 351.9)

  const dateStr = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const PIPELINE = [
    { label: 'Live', path: '/command-center', badge: null },
    { label: 'Today', path: '/invoices', badge: todayCount || null },
    { label: 'Pending', path: '/gst-queue', badge: pendingCount || null },
    { label: 'Workshop', path: '/orders', badge: workshopCount || null },
    { label: 'Cash Book', path: '/cash-flow', badge: null },
    { label: "What's New", path: '/updates', badge: null },
  ];

  const QUICK_ACTIONS = [
    { label: 'POS', path: '/pos', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2" /></svg> },
    { label: 'New Order', path: '/orders/new', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M12 3 L21 12 L12 21 L3 12 Z" /><path d="M12 8 v8 M8 12 h8" /></svg> },
    { label: 'Advance', path: '/advance-money', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M12 3 v13 M7 11 l5 5 5-5" /><path d="M5 20 H19" /></svg> },
    { label: 'Settlement', path: '/settlement', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M7 16 L17 8 M17 16 L7 8" /><circle cx="7" cy="8" r="2.2" /><circle cx="17" cy="16" r="2.2" /></svg> },
    { label: 'Customers', path: '/customers', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="9" cy="7" r="3" /><path d="M3 21 v-2 a5 5 0 0 1 10 0 v2" /><path d="M16 11 a3 3 0 0 1 0 6 M21 21 v-2 a5 5 0 0 0-3-4.65" /></svg> },
    { label: 'Reports', path: '/reports', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M4 20 V8 l4-4 h8 l4 4 v12 H4 Z" /><path d="M8 12 h8 M8 16 h5" /></svg> },
    { label: 'HUID Mgr', path: '/huid-manager', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="8" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /><rect x="13" y="13" width="8" height="8" rx="1.5" /></svg> },
  ];

  const statusTag = (s) => {
    const v = (s || '').toLowerCase();
    if (v === 'estimate') return <span className="tag est">EST</span>;
    return null;
  };
  const statusState = (s) => {
    const v = (s || '').toLowerCase();
    if (v === 'finalized' || v === 'paid') return <div className="state paid">Finalised</div>;
    if (v === 'estimate') return <div className="state est">Estimate</div>;
    if (v === 'cancelled') return <div className="state due">Cancelled</div>;
    return <div className="state est">{s || 'Draft'}</div>;
  };

  return (
    <AppLayout>
      <style>{STYLES}</style>
      <div className={`tc-root${shown ? ' in' : ''}${darkMode ? ' dark' : ''}`}>

        {/* header actions row */}
        <div className="tc-hdr-row">
          <AISearch firmId={firm} />
          <div className="tc-hdr-right">
            <button className="hdr-btn" onClick={fetchAll} title="Refresh">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M1 4 v6 h6" /><path d="M3.51 15 a9 9 0 1 0 .49-4" /></svg>
            </button>
            <button className="hdr-btn" onClick={() => setDarkMode(d => !d)} title="Toggle theme">
              {darkMode
                ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="4" /><path d="M12 2 v2 M12 20 v2 M4.22 4.22 l1.42 1.42 M18.36 18.36 l1.42 1.42 M2 12 h2 M20 12 h2 M4.22 19.78 l1.42-1.42 M18.36 5.64 l1.42-1.42" /></svg>
                : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 12.79 A9 9 0 1 1 11.21 3 A7 7 0 0 0 21 12.79 Z" /></svg>
              }
            </button>
          </div>
        </div>

        {/* greeting */}
        <div className="tc-head">
          <div className="tc-eyebrow">The Counter · {dateStr}</div>
          <h1 className="display">{greeting}, <span className="em">{firstName}</span></h1>
          <div className="head-rule" aria-hidden="true"><i /><b>◆</b><i style={{ transform: 'scaleX(-1)' }} /></div>
          <div className="subgreet">
            Junagadh showroom <span className="dotsep">·</span>
            <span className={`firm-chip${firm === 'IE1' ? ' ie1' : ''}`}>{firm}</span>
          </div>
        </div>

        {/* pipeline bar */}
        <div className="pipeline reveal">
          <div className="pipe-tabs">
            {PIPELINE.map(({ label, path, badge }) => (
              <button key={label} className={`pipe-btn${location.pathname === path ? ' active' : ''}`} onClick={() => navigate(path)}>
                {label}
                {badge > 0 && <span className="pipe-badge">{badge}</span>}
              </button>
            ))}
          </div>
          <div className="pipe-right">
            {weather && <span className="pipe-weather">{weather.icon} {weather.temp}°C</span>}
            {clock && <span className="pipe-clock mono">{clock}</span>}
          </div>
        </div>

        {/* top grid: hero + stat tiles */}
        <div className="top-grid">
          <section className="hero reveal">
            <div className="htop">
              <div className="lbl">Today's sales</div>
              <div className="live"><span className="dot" />Live</div>
            </div>
            <div className="big"><span className="cur">₹</span>{fmt(todayAmount)}</div>
            <div className="subline">
              <b>{todayCount} {todayCount === 1 ? 'bill' : 'bills'}</b> · {todayFinalized} finalised · {pendingCount} pending
            </div>
            <div className="actions">
              <button className="btn btn-gold" onClick={() => navigate('/pos')}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M12 5 V19 M5 12 H19" /></svg>
                New Bill
              </button>
              <button className="btn btn-ghost" onClick={() => navigate('/advance-money')}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M12 3 v13 M7 11 l5 5 5-5" /><path d="M5 20 H19" /></svg>
                Take Advance
              </button>
            </div>
          </section>

          <section className="stats m-stagger">
            <div className="stat reveal">
              <div className="sh"><span className="lbl">Bills Today</span><span className="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="5" y="3" width="14" height="18" rx="1.5" /><path d="M8 8 H16 M8 12 H16 M8 16 H13" /></svg></span></div>
              <div className="val">{todayCount}</div>
              <div className="cap">{todayFinalized} finalised today</div>
            </div>
            <div className="stat reveal">
              <div className="sh"><span className="lbl">Cash Due</span><span className="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.4" /></svg></span></div>
              <div className="val red"><span className="cur">₹</span>{fmt(cashPending)}</div>
              <div className="cap">outstanding from customers</div>
            </div>
            <div className="stat reveal">
              <div className="sh"><span className="lbl">Fine Due</span><span className="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M6 8 L18 8 L21 13 L12 21 L3 13 Z" /><path d="M9 8 L12 21 L15 8" /></svg></span></div>
              <div className="val">{finePending.toFixed(2)}<span className="cur"> g</span></div>
              <div className="cap">fine gold to suppliers</div>
            </div>
            <div className="stat reveal">
              <div className="sh"><span className="lbl">Estimates</span><span className="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="12" cy="12" r="8" /><path d="M12 8 v4 l3 2" /></svg></span></div>
              <div className="val">{pendingCount}</div>
              <div className="cap">awaiting finalise</div>
            </div>
          </section>
        </div>

        {/* gold rate strip */}
        <section className="rate-card reveal">
          <div>
            <div className="lbl gold">22K · 916</div>
            <div className="rmain">
              <span className="rv">₹{fmt(rate22)}<small>/g</small></span>
              {goldChange !== 0 && (
                <span className={`rd ${goldUp ? 'up' : 'down'}`}>{goldUp ? '▲' : '▼'} {fmt(Math.abs(goldChange))}</span>
              )}
            </div>
          </div>
          <div className="sep" />
          <div>
            <div className="lbl gold">18K · 750</div>
            <div className="rmain"><span className="rv">₹{fmt(rate18)}<small>/g</small></span></div>
          </div>
          <div className="updated">
            {goldRate?.last_updated ? `Locked ${fmtTime(goldRate.last_updated)}` : 'Rate not set'}
            {goldRate?.market_name ? <><br />{goldRate.market_name}</> : null}
          </div>
        </section>

        {/* alert bar */}
        {(pendingCount > 0 || workshopCount > 0) && (
          <div className="alertbar reveal">
            <span className="ai"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M12 3 L22 20 H2 Z" /><path d="M12 10 V14 M12 17 h.01" /></svg></span>
            {pendingCount > 0 && <span className="lk" role="button" tabIndex={0} onClick={() => navigate('/gst-queue')}>{pendingCount} estimate{pendingCount === 1 ? '' : 's'} awaiting finalisation</span>}
            {pendingCount > 0 && workshopCount > 0 && <span className="sep">·</span>}
            {workshopCount > 0 && <span className="lk" role="button" tabIndex={0} onClick={() => navigate('/orders')}>{workshopCount} order{workshopCount === 1 ? '' : 's'} in the workshop</span>}
          </div>
        )}

        {/* mid grid: gauge + workshop + activity */}
        <div className="mid-grid">
          <section className="panel reveal">
            <div className="panel-h"><h3>Today so far</h3><div className="cnt">Finalised</div></div>
            <div className="panel-body">
              <div className="gauge-wrap">
                <div className="gauge">
                  <svg viewBox="0 0 132 132">
                    <circle cx="66" cy="66" r="56" fill="none" stroke="var(--rule-soft)" strokeWidth="13" strokeLinecap="round" strokeDasharray="264 351.9" transform="rotate(135 66 66)" />
                    <circle cx="66" cy="66" r="56" fill="none" stroke="var(--gold)" strokeWidth="13" strokeLinecap="round" strokeDasharray={`${gaugeArc} 351.9`} transform="rotate(135 66 66)" style={{ transition: 'stroke-dasharray .9s var(--ease)' }} />
                  </svg>
                  <div className="center">
                    <span className="pct">{Math.round(finalizePct * 100)}%</span>
                    <span className="pl">finalised</span>
                  </div>
                </div>
                <div className="gauge-meta">
                  <div className="gm-big">{todayFinalized}/{todayCount}</div>
                  <div className="gm-sub">bills finalised</div>
                  <div className="gm-note">₹{fmt(todayAmount)} billed today ·<br />{pendingCount} estimate{pendingCount === 1 ? '' : 's'} pending</div>
                </div>
              </div>
            </div>
          </section>

          <section className="panel reveal">
            <div className="panel-h"><h3>In the workshop</h3><button className="link" onClick={() => navigate('/orders')}>Orders</button></div>
            {loading ? <SkelRows n={3} /> : orders.length === 0 ? (
              <div className="panel-body"><div className="empty">
                <div className="ring"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M12 3 L21 12 L12 21 L3 12 Z" /></svg></div>
                <div className="et">No active orders</div>
                <div className="es">Orders in production show up here.</div>
              </div></div>
            ) : (
              <div className="panel-body">
                {orders.slice(0, 4).map((o, i) => {
                  const pct = orderPct(o);
                  return (
                    <div className="prog" key={o.id || o.order_number || i}>
                      <div className="ph">
                        <span className="pn">{o.customer_name || 'Order'} <small>· {o.order_number || ''}</small></span>
                        <span className="pv">{pct}%</span>
                      </div>
                      <div className="track"><i style={{ transform: `scaleX(${Math.min(100, pct) / 100})` }} /></div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="panel reveal">
            <div className="panel-h"><h3>Recent activity</h3><div className="cnt">Ledger</div></div>
            {loading ? <SkelRows n={3} /> : activity.length === 0 ? (
              <div className="panel-body"><div className="empty">
                <div className="ring"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M4 7 h16 M4 12 h16 M4 17 h10" /></svg></div>
                <div className="et">Nothing yet</div>
                <div className="es">Entries and settlements appear here.</div>
              </div></div>
            ) : (
              <div className="panel-body">
                {activity.slice(0, 5).map((a, i) => (
                  <div className="row" key={a.id || i}>
                    <div className="avatar wine">{a.type === 'settlement' ? '💰' : '💎'}</div>
                    <div className="info">
                      <div className="top"><span className="name">{a.description || (a.type === 'settlement' ? 'Settlement' : 'Entry')}</span></div>
                      <div className="no">{timeAgo(a.date)}</div>
                    </div>
                    {a.amount != null && <div className="amt-wrap"><div className="amt">₹{fmt(a.amount)}</div></div>}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* lists grid: recent bills + pending estimates */}
        <div className="lists-grid">
          <section className="panel reveal">
            <div className="panel-h"><h3>Recent bills</h3><button className="link" onClick={() => navigate('/invoices')}>View all</button></div>
            {loading ? <SkelRows n={4} /> : invoices.length === 0 ? (
              <div className="panel-body"><div className="empty">
                <div className="ring"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="5" y="3" width="14" height="18" rx="1.5" /><path d="M8 8 H16 M8 12 H16" /></svg></div>
                <div className="et">No bills yet</div>
                <div className="es">Finalised invoices show up here.</div>
              </div></div>
            ) : (
              <div className="panel-body">
                {invoices.slice(0, 5).map((inv, i) => (
                  <div className="row" key={inv.id || i} onClick={() => navigate('/invoices')}>
                    <div className="avatar">{initial(inv.customer_name)}</div>
                    <div className="info">
                      <div className="top"><span className="name">{inv.customer_name || 'Customer'}</span>{statusTag(inv.status)}</div>
                      <div className="no">{inv.invoice_number || inv.quotation_number || '—'} · {fmtTime(inv.created_at)}</div>
                    </div>
                    <div className="amt-wrap">
                      <div className="amt">₹{fmt(inv.grand_total)}</div>
                      {statusState(inv.status)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="panel reveal">
            <div className="panel-h"><h3>Pending estimates</h3><button className="link" onClick={() => navigate('/gst-queue')}>Queue</button></div>
            {loading ? <SkelRows n={3} /> : estimates.length === 0 ? (
              <div className="panel-body"><div className="empty">
                <div className="ring"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="12" cy="12" r="8" /><path d="M12 8 v4 l3 2" /></svg></div>
                <div className="et">No pending estimates</div>
                <div className="es">Estimates waiting to finalise appear here.</div>
              </div></div>
            ) : (
              <div className="panel-body">
                {estimates.slice(0, 5).map((e, i) => (
                  <div className="row" key={e.id || i} onClick={() => navigate('/gst-queue')}>
                    <div className="avatar">{initial(e.customer_name || e.customer?.name)}</div>
                    <div className="info">
                      <div className="top"><span className="name">{e.customer_name || e.customer?.name || 'Customer'}</span><span className="tag est">EST</span></div>
                      <div className="no">{e.invoice_number || e.quotation_number || e.id || '—'} · {fmtTime(e.created_at)}</div>
                    </div>
                    <div className="amt-wrap"><div className="amt red">₹{fmt(e.grand_total)}</div><div className="state est">Estimate</div></div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* quick actions */}
        <section className="panel reveal qa-panel">
          <div className="panel-h"><h3>Quick actions</h3></div>
          <div className="qa-grid">
            {QUICK_ACTIONS.map(({ label, path, icon }) => (
              <button key={label} className="qa-btn m-lift" onClick={() => navigate(path)}>
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </div>
        </section>

      </div>
    </AppLayout>
  );
}
