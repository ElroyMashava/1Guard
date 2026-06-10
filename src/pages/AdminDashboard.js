import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, Marker, Popup, Polyline, TileLayer, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useNavigate } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import { auth, db } from '../firebase';
import {
  addDoc, collection, deleteDoc, doc, getDocs, onSnapshot,
  orderBy, query, serverTimestamp, updateDoc, where,
} from 'firebase/firestore';
import { useIsMobile } from '../hooks/useWindowSize';

const LOGO_SRC = '/logo1.png';
delete L.Icon.Default.prototype._getIconUrl;
const makeIcon = (color) => new L.Icon({
  iconRetinaUrl: `https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-${color}-2x.png`,
  iconUrl: `https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-${color}.png`,
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
  iconSize: [25, 41], iconAnchor: [12, 41],
});
const blueIcon = makeIcon('blue'), redIcon = makeIcon('red'), orangeIcon = makeIcon('orange');
const emptySiteForm = { name: '', guards: 0, patrolsPerShift: 0, shiftStart: '', shiftEnd: '', firearms: false, dog: false };
const emptyGuardForm = { name: '', email: '', password: '', phone: '' };

const formatDateTime = (v) => {
  if (!v) return 'Just now';
  if (v?.toDate) return v.toDate().toLocaleString();
  if (v instanceof Date) return v.toLocaleString();
  const p = new Date(v);
  return !Number.isNaN(p.getTime()) ? p.toLocaleString() : 'Just now';
};
const getTimeMs = (v) => {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (v?.toDate) return v.toDate().getTime();
  if (v instanceof Date) return v.getTime();
  const p = new Date(v).getTime();
  return Number.isNaN(p) ? 0 : p;
};

const ADMIN_CSS = `
*{box-sizing:border-box}

/* ── LAYOUT ── */
.ad-shell { display:flex; min-height:100vh; background:#f0f5fa; }

.ad-sidebar {
  width:230px; flex-shrink:0;
  background:#0a1628;
  display:flex; flex-direction:column;
  position:sticky; top:0; height:100vh;
  border-right:1px solid rgba(255,255,255,0.06);
}
.ad-sidebar-brand {
  display:flex; align-items:center; gap:10px;
  padding:18px 16px 14px;
  border-bottom:1px solid rgba(255,255,255,0.06);
}
.ad-sidebar-logo {
  width:36px; height:36px; object-fit:contain;
  border-radius:10px; background:rgba(255,255,255,0.08);
  padding:4px; border:1px solid rgba(255,255,255,0.1);
}
.ad-sidebar-name { font-size:14px; font-weight:800; color:#fff; letter-spacing:-0.3px; }
.ad-sidebar-role { font-size:10px; color:rgba(255,255,255,0.3); font-weight:500; text-transform:uppercase; letter-spacing:0.06em; }

.ad-sidebar-kpis {
  display:grid; grid-template-columns:1fr 1fr;
  gap:6px; padding:12px 12px;
  border-bottom:1px solid rgba(255,255,255,0.06);
}
.ad-kpi {
  background:rgba(255,255,255,0.04);
  border:1px solid rgba(255,255,255,0.07);
  border-radius:10px; padding:9px; text-align:center;
}
.ad-kpi-warn { background:rgba(239,68,68,0.1); border-color:rgba(239,68,68,0.2); }
.ad-kpi-num { display:block; font-size:22px; font-weight:800; color:#fff; line-height:1.1; }
.ad-kpi-warn .ad-kpi-num { color:#fca5a5; }
.ad-kpi-lbl { display:block; font-size:9px; font-weight:700; text-transform:uppercase; letter-spacing:0.07em; color:rgba(255,255,255,0.3); margin-top:2px; }

.ad-sidebar-nav { flex:1; padding:8px 10px; display:flex; flex-direction:column; gap:2px; overflow-y:auto; }
.ad-nav-btn {
  display:flex; align-items:center; gap:9px;
  padding:9px 11px; border-radius:10px;
  border:none; background:none; cursor:pointer;
  width:100%; text-align:left; transition:all 0.15s;
  color:rgba(255,255,255,0.4);
}
.ad-nav-btn:hover { background:rgba(255,255,255,0.07); color:rgba(255,255,255,0.75); }
.ad-nav-btn-active { background:rgba(79,142,247,0.15) !important; color:#fff !important; }
.ad-nav-btn-active .ad-nav-icon { color:#4f8ef7 !important; }
.ad-nav-icon { font-size:17px; width:20px; text-align:center; flex-shrink:0; }
.ad-nav-label { font-size:12px; font-weight:600; flex:1; }
.ad-nav-badge { background:#ef4444; color:#fff; border-radius:20px; padding:2px 6px; font-size:9px; font-weight:800; }
.ad-sidebar-logout {
  margin:0 10px 16px; background:rgba(255,255,255,0.06);
  border:1px solid rgba(255,255,255,0.08); border-radius:9px;
  padding:9px; font-size:12px; font-weight:700;
  color:rgba(255,255,255,0.4); cursor:pointer; transition:all 0.15s;
}
.ad-sidebar-logout:hover { background:rgba(255,255,255,0.1); color:rgba(255,255,255,0.7); }

/* ── MAIN ── */
.ad-main { flex:1; display:flex; flex-direction:column; min-height:100vh; }
.ad-topbar {
  background:#fff; border-bottom:1px solid #e8edf5;
  padding:14px 24px; display:flex; align-items:center;
  justify-content:space-between; gap:12px; flex-wrap:wrap;
  position:sticky; top:0; z-index:40;
}
.ad-topbar-title { font-size:20px; font-weight:800; color:#0f172a; letter-spacing:-0.4px; }
.ad-topbar-sub { font-size:11px; color:#94a3b8; font-weight:500; margin-top:2px; }
.ad-topbar-alerts { display:flex; gap:8px; flex-wrap:wrap; }
.ad-alert-pill {
  display:flex; align-items:center; gap:7px;
  border-radius:10px; padding:7px 12px;
  font-size:12px; font-weight:700;
  border:1px solid transparent;
}
.ad-alert-sos { background:#fee2e2; color:#dc2626; border-color:#fca5a5; animation:ad-pulse-sos 1.5s infinite; }
.ad-alert-warn { background:#fef3c7; color:#b45309; border-color:#fcd34d; }
@keyframes ad-pulse-sos { 0%,100%{opacity:1}50%{opacity:0.7} }
.ad-content { flex:1; padding:20px 24px 40px; overflow-y:auto; }

/* ── MOBILE ── */
.ad-mobile-shell { min-height:100vh; background:#f0f5fa; }
.ad-mobile-topbar {
  background:#0a1628; padding:11px 14px;
  display:flex; align-items:center; justify-content:space-between;
  position:sticky; top:0; z-index:50;
}
.ad-mobile-brand { display:flex; align-items:center; gap:9px; }
.ad-mobile-logo { width:32px; height:32px; object-fit:contain; border-radius:8px; background:rgba(255,255,255,0.08); padding:4px; border:1px solid rgba(255,255,255,0.1); }
.ad-mobile-title { font-size:14px; font-weight:800; color:#fff; letter-spacing:-0.3px; }
.ad-mobile-sub { font-size:10px; color:rgba(255,255,255,0.35); }
.ad-mobile-nav {
  position:fixed; bottom:0; left:0; right:0; background:#fff;
  border-top:1px solid #e8edf5; display:grid; grid-template-columns:repeat(5,1fr);
  padding:8px 4px 14px; z-index:50;
  box-shadow:0 -4px 20px rgba(0,0,0,0.06);
}
.ad-mobile-nav-btn { display:flex; flex-direction:column; align-items:center; gap:3px; background:none; border:none; cursor:pointer; padding:4px 2px; font-size:10px; font-weight:700; color:#94a3b8; transition:color 0.15s; }
.ad-mobile-nav-active { color:#2563eb; }

/* ── SHARED ── */
.ad-fade { animation:adFade 0.2s ease forwards; }
@keyframes adFade { from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)} }

.ad-panel { background:#fff; border:1px solid #e8edf5; border-radius:18px; overflow:hidden; }
.ad-panel-head { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; padding:18px 20px 14px; border-bottom:1px solid #f1f5f9; }
.ad-eyebrow { font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; color:#94a3b8; margin-bottom:3px; }
.ad-panel-title { font-size:18px; font-weight:800; color:#0f172a; letter-spacing:-0.3px; margin:0 0 2px; }
.ad-panel-sub { font-size:12px; color:#94a3b8; margin:0; line-height:1.5; }

.ad-two-col { display:grid; grid-template-columns:320px 1fr; gap:18px; align-items:start; }
.ad-stack { display:flex; flex-direction:column; gap:14px; }

.ad-card { background:#fff; border:1px solid #e8edf5; border-radius:16px; padding:18px; }
.ad-card-sticky { position:sticky; top:80px; }
.ad-card-head { display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:16px; }
.ad-card-head h3 { font-size:15px; font-weight:800; color:#0f172a; letter-spacing:-0.3px; margin:0; }
.ad-card-badge { font-size:10px; font-weight:700; background:#dbeafe; color:#1d4ed8; border-radius:20px; padding:3px 9px; white-space:nowrap; }

.ad-form-stack { display:flex; flex-direction:column; gap:10px; }
.ad-field-label { display:block; font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; color:#64748b; margin-bottom:4px; }
.ad-input, .ad-textarea { width:100%; padding:11px 12px; border:1.5px solid #e2e8f0; border-radius:10px; font-size:13px; color:#0f172a; background:#f8fafc; outline:none; transition:all 0.15s; }
.ad-input:focus, .ad-textarea:focus { border-color:#2563eb; background:#fff; box-shadow:0 0 0 3px rgba(37,99,235,0.08); }
.ad-textarea { min-height:100px; resize:vertical; }
.ad-check-row { display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:#475569; cursor:pointer; padding:4px 0; }

.ad-btn-primary, .ad-btn-secondary, .ad-btn-sm-primary, .ad-btn-sm-secondary, .ad-btn-sm-danger {
  border:none; border-radius:9px; font-weight:700; cursor:pointer; transition:all 0.15s;
}
.ad-btn-primary, .ad-btn-secondary { padding:12px 16px; font-size:13px; border-radius:11px; width:100%; }
.ad-btn-sm-primary, .ad-btn-sm-secondary, .ad-btn-sm-danger { padding:6px 11px; font-size:12px; }
.ad-btn-primary, .ad-btn-sm-primary { background:#0f2040; color:#fff; }
.ad-btn-primary:hover, .ad-btn-sm-primary:hover { background:#1e3d73; }
.ad-btn-secondary, .ad-btn-sm-secondary { background:#f1f5f9; color:#475569; }
.ad-btn-secondary:hover, .ad-btn-sm-secondary:hover { background:#e2e8f0; }
.ad-btn-sm-danger { background:#fee2e2; color:#dc2626; border:1px solid #fca5a5; }
.ad-btn-sm-danger:hover { background:#fecaca; }

.ad-chip { display:inline-flex; align-items:center; padding:3px 9px; border-radius:20px; font-size:10px; font-weight:700; white-space:nowrap; }
.ad-chip-green { background:#dcfce7; color:#15803d; }
.ad-chip-red { background:#fee2e2; color:#dc2626; }
.ad-chip-orange { background:#fef3c7; color:#b45309; }
.ad-chip-blue { background:#dbeafe; color:#1d4ed8; }

.ad-legend { display:flex; gap:6px; flex-wrap:wrap; align-items:center; }
.ad-legend-item { display:flex; align-items:center; gap:5px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:20px; padding:5px 10px; font-size:11px; font-weight:600; color:#475569; }
.ad-dot { width:8px; height:8px; border-radius:50%; display:inline-block; }
.ad-dot-red { background:#ef4444; }
.ad-dot-orange { background:#f59e0b; }
.ad-dot-blue { background:#3b82f6; }

/* GUARD GRID */
.ad-guard-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(260px,1fr)); gap:12px; }
.ad-guard-card { background:#f8fafc; border:1px solid #e8edf5; border-radius:14px; padding:14px; transition:all 0.15s; }
.ad-guard-card:hover { border-color:#bfdbfe; }
.ad-guard-card-top { display:flex; align-items:flex-start; gap:10px; margin-bottom:11px; }
.ad-guard-avatar { width:40px; height:40px; border-radius:12px; background:#0f2040; color:#fff; font-size:13px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
.ad-guard-info { flex:1; min-width:0; }
.ad-guard-name { font-size:13px; font-weight:800; color:#0f172a; }
.ad-guard-email, .ad-guard-phone { font-size:11px; color:#94a3b8; margin-top:1px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ad-status-badge { display:inline-flex; padding:3px 8px; border-radius:20px; font-size:9px; font-weight:800; white-space:nowrap; }
.ad-status-on { background:#dcfce7; color:#15803d; }
.ad-status-off { background:#fee2e2; color:#dc2626; }
.ad-status-idle { background:#f1f5f9; color:#64748b; }
.ad-guard-meta { display:grid; grid-template-columns:1fr 1fr; gap:7px; border-top:1px solid #e2e8f0; padding-top:10px; }
.ad-meta-item span { display:block; font-size:9px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; color:#94a3b8; margin-bottom:1px; }
.ad-meta-item strong { display:block; font-size:11px; font-weight:700; color:#0f172a; }
.ad-guard-liveness-row { display:flex; align-items:center; gap:7px; border-top:1px solid #f1f5f9; padding-top:9px; margin-top:4px; flex-wrap:wrap; }
.ad-liveness-label { font-size:9px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; color:#94a3b8; }
.ad-liveness-time { font-size:10px; color:#94a3b8; margin-left:auto; }

/* TABLE */
.ad-table-head { display:grid; grid-template-columns:1.4fr 1fr 1.2fr 0.7fr 0.8fr 0.8fr; gap:10px; padding:10px 16px; background:#f8fafc; border-radius:10px; margin:14px 16px 8px; font-size:9px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; color:#94a3b8; }
.ad-table-row { display:grid; grid-template-columns:1.4fr 1fr 1.2fr 0.7fr 0.8fr 0.8fr; gap:10px; padding:12px 16px; border-bottom:1px solid #f1f5f9; align-items:center; transition:background 0.1s; }
.ad-table-row:hover { background:#f8fafc; }
.ad-table-row:last-child { border-bottom:none; }
.ad-row-main { font-size:12px; font-weight:700; color:#0f172a; }
.ad-row-sub { font-size:10px; color:#94a3b8; margin-top:1px; font-family:monospace; }

/* MESSAGES */
.ad-msg-feed { display:flex; flex-direction:column; gap:9px; }
.ad-msg-card { background:#f8fafc; border:1px solid #e8edf5; border-radius:12px; padding:13px; transition:all 0.15s; }
.ad-msg-card:hover { border-color:#bfdbfe; }
.ad-msg-top { display:flex; align-items:flex-start; gap:9px; margin-bottom:8px; }
.ad-msg-avatar { width:34px; height:34px; border-radius:9px; background:#2563eb; color:#fff; font-size:12px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
.ad-msg-meta { flex:1; }
.ad-msg-name { font-size:12px; font-weight:800; color:#0f172a; }
.ad-msg-site { font-size:10px; color:#94a3b8; margin-top:1px; }
.ad-msg-text { font-size:12px; color:#475569; line-height:1.5; }
.ad-reply-preview { background:#f8fafc; border:1.5px solid #e2e8f0; border-radius:10px; padding:11px; margin-bottom:4px; }
.ad-reply-label { font-size:9px; font-weight:700; text-transform:uppercase; letter-spacing:0.07em; color:#2563eb; margin-bottom:5px; }
.ad-reply-bubble { margin-top:7px; background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:8px; font-size:12px; color:#64748b; font-style:italic; line-height:1.4; }

.ad-empty-state { display:flex; flex-direction:column; align-items:center; justify-content:center; padding:30px 20px; color:#94a3b8; text-align:center; }
.ad-empty-icon { font-size:28px; margin-bottom:8px; opacity:0.5; }
.ad-empty-state p { font-size:12px; font-weight:600; }

/* POPUP (Leaflet) */
.ad-popup { min-width:260px; padding:4px 0; font-family:-apple-system,BlinkMacSystemFont,sans-serif; }
.ad-popup-head { display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:10px; }
.ad-popup-title { font-size:15px; font-weight:800; color:#0f172a; margin:0; }
.ad-popup-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:10px; }
.ad-popup-stat { background:#f8fafc; border:1px solid #e2e8f0; border-radius:9px; padding:8px; }
.ad-popup-stat span { display:block; font-size:8px; font-weight:700; text-transform:uppercase; letter-spacing:0.07em; color:#94a3b8; margin-bottom:2px; }
.ad-popup-stat strong { font-size:13px; font-weight:800; color:#0f172a; }
.ad-popup-row { display:flex; justify-content:space-between; align-items:center; padding:5px 0; border-top:1px solid #f1f5f9; }
.ad-popup-label { font-size:9px; font-weight:700; text-transform:uppercase; letter-spacing:0.07em; color:#94a3b8; margin-bottom:5px; }
.ad-popup-val { font-size:11px; font-weight:700; color:#0f172a; }
.ad-popup-section { margin-top:8px; }
.ad-popup-empty { font-size:11px; color:#94a3b8; padding:4px 0; }
.ad-popup-guard-row { display:flex; align-items:center; gap:7px; padding:6px 0; border-bottom:1px solid #f1f5f9; }
.ad-popup-guard-row:last-child { border-bottom:none; }
.ad-popup-guard-avatar { width:26px; height:26px; border-radius:7px; background:#0f2040; color:#fff; font-size:9px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
.ad-popup-guard-name { font-size:11px; font-weight:700; color:#0f172a; }
.ad-popup-guard-sub { font-size:9px; color:#94a3b8; }
.ad-popup-actions { display:flex; gap:5px; margin-top:10px; flex-wrap:wrap; }
.ad-popup-form-title { font-size:14px; font-weight:800; color:#0f172a; margin:0 0 8px; }
.ad-popup-input { width:100%; padding:8px 9px; border:1.5px solid #e2e8f0; border-radius:8px; font-size:12px; color:#0f172a; background:#f8fafc; outline:none; margin-bottom:6px; }
.ad-popup-time-row { display:grid; grid-template-columns:1fr 1fr; gap:5px; }

/* MODALS */
.ad-overlay { position:fixed; inset:0; background:rgba(5,12,26,0.6); backdrop-filter:blur(6px); z-index:200; display:flex; align-items:center; justify-content:center; padding:16px; animation:adFade 0.2s ease; }
.ad-modal { background:#fff; border-radius:18px; width:100%; max-width:540px; padding:22px; box-shadow:0 20px 60px rgba(0,0,0,0.18); max-height:90vh; overflow-y:auto; }
.ad-modal-lg { max-width:820px; }
.ad-modal-head { display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:5px; }
.ad-modal-eyebrow { font-size:9px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; color:#2563eb; margin-bottom:3px; }
.ad-modal-title { font-size:20px; font-weight:800; color:#0f172a; letter-spacing:-0.4px; margin:0; }
.ad-modal-sub { font-size:12px; color:#94a3b8; margin-bottom:16px; line-height:1.5; }
.ad-modal-close { width:32px; height:32px; border-radius:50%; border:1px solid #e2e8f0; background:#f8fafc; cursor:pointer; font-size:13px; color:#64748b; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
.ad-modal-actions { display:flex; gap:9px; justify-content:flex-end; margin-top:18px; }
.ad-modal-actions .ad-btn-primary, .ad-modal-actions .ad-btn-secondary { width:auto; padding:10px 20px; }

.ad-guard-select-list { display:flex; flex-direction:column; gap:7px; max-height:280px; overflow-y:auto; margin-bottom:5px; }
.ad-guard-select-row { display:flex; align-items:center; gap:9px; padding:11px; border-radius:11px; border:1.5px solid #e2e8f0; background:#f8fafc; cursor:pointer; transition:all 0.15s; }
.ad-guard-select-row:hover { border-color:#bfdbfe; }
.ad-guard-select-row.selected { border-color:#2563eb; background:#dbeafe; }
.ad-guard-select-avatar { width:32px; height:32px; border-radius:9px; background:#0f2040; color:#fff; font-size:12px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
.ad-guard-select-name { font-size:13px; font-weight:700; color:#0f172a; }
.ad-guard-select-sub { font-size:10px; color:#94a3b8; margin-top:1px; }

.ad-summary-stat { background:#f8fafc; border:1px solid #e2e8f0; border-radius:11px; padding:11px 13px; }
.ad-summary-label { font-size:9px; font-weight:700; text-transform:uppercase; letter-spacing:0.07em; color:#94a3b8; margin-bottom:3px; }
.ad-summary-val { font-size:17px; font-weight:800; color:#0f172a; letter-spacing:-0.3px; }

/* PANIC */
.ad-panic-overlay { position:fixed; inset:0; background:rgba(5,12,26,0.7); backdrop-filter:blur(8px); z-index:500; display:flex; align-items:center; justify-content:center; padding:20px; animation:adFade 0.2s ease; }
.ad-panic-card { background:#fff; border:3px solid #dc2626; border-radius:20px; width:100%; max-width:500px; overflow:hidden; box-shadow:0 0 0 8px rgba(220,38,38,0.1),0 24px 80px rgba(0,0,0,0.2); }
.ad-panic-header { background:linear-gradient(135deg,#dc2626,#991b1b); padding:18px 20px; text-align:center; color:#fff; }
.ad-panic-header-title { font-size:18px; font-weight:900; letter-spacing:0.04em; margin-bottom:2px; }
.ad-panic-header-sub { font-size:12px; opacity:0.85; font-weight:500; }
.ad-panic-body { padding:18px 20px; }
.ad-panic-row { display:flex; justify-content:space-between; align-items:center; padding:9px 0; border-bottom:1px solid #f1f5f9; }
.ad-panic-row:last-of-type { border-bottom:none; }
.ad-panic-label { font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:0.07em; color:#94a3b8; }
.ad-panic-val { font-size:13px; font-weight:800; color:#0f172a; text-align:right; }
.ad-panic-msg { margin-top:11px; background:#fee2e2; border:1px solid #fca5a5; border-radius:11px; padding:11px; font-size:12px; color:#dc2626; font-weight:600; line-height:1.5; }
.ad-panic-footer { padding:0 20px 20px; }
.ad-panic-ack { width:100%; background:#dc2626; color:#fff; border:none; border-radius:11px; padding:14px; font-size:14px; font-weight:800; cursor:pointer; transition:all 0.15s; }
.ad-panic-ack:hover { background:#b91c1c; }

/* TOAST */
.ad-toast { position:fixed; bottom:24px; left:50%; transform:translateX(-50%); padding:11px 22px; border-radius:12px; font-size:13px; font-weight:700; z-index:600; white-space:nowrap; box-shadow:0 8px 30px rgba(0,0,0,0.15); pointer-events:none; animation:adFade 0.2s ease; }
.ad-toast-success { background:#0f2040; color:#fff; }
.ad-toast-error { background:#dc2626; color:#fff; }

/* RESPONSIVE */
@media(max-width:700px) { .ad-table-head,.ad-table-row { grid-template-columns:1fr 1fr 1fr } .ad-table-head>div:nth-child(n+4),.ad-table-row>div:nth-child(n+4) { display:none } }
@media(max-width:1000px) { .ad-two-col{grid-template-columns:1fr} .ad-card-sticky{position:static} }
@media(max-width:767px) { .ad-shell{display:none} }
@media(min-width:768px) { .ad-mobile-shell{display:none} }
`;

export default function AdminDashboard() {
  const navigate = useNavigate();
  const isMobile = useIsMobile();

  const [sites, setSites] = useState([]);
  const [guards, setGuards] = useState([]);
  const [deployments, setDeployments] = useState([]);
  const [patrols, setPatrols] = useState([]);
  const [panicAlerts, setPanicAlerts] = useState([]);
  const [guardMessages, setGuardMessages] = useState([]);
  const [livelinessChecks, setLivelinessChecks] = useState([]);

  const [activeView, setActiveView] = useState('map');
  const [newSiteCoords, setNewSiteCoords] = useState(null);
  const [deploySite, setDeploySite] = useState(null);
  const [selectedGuards, setSelectedGuards] = useState([]);
  const [editingSite, setEditingSite] = useState(null);
  const [selectedPatrol, setSelectedPatrol] = useState(null);
  const [selectedLiveliness, setSelectedLiveliness] = useState(null);
  const [siteFormData, setSiteFormData] = useState(emptySiteForm);
  const [editSiteFormData, setEditSiteFormData] = useState(emptySiteForm);
  const [guardFormData, setGuardFormData] = useState(emptyGuardForm);
  const [selectedGuardForMessage, setSelectedGuardForMessage] = useState(null);
  const [adminMessageText, setAdminMessageText] = useState('');
  const [messageSending, setMessageSending] = useState(false);
  const [replyingToMessage, setReplyingToMessage] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [replySending, setReplySending] = useState(false);
  const [toast, setToast] = useState(null);
  const toastRef = useRef(null);
  const sirenRef = useRef(null);

  const activePanicAlert = useMemo(() => panicAlerts.find((a) => a.status === 'open') || null, [panicAlerts]);

  const showToast = (text, variant = 'success') => {
    setToast({ text, variant });
    clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToast(null), 3200);
  };

  const startSiren = () => {
    if (sirenRef.current) return;
    sirenRef.current = setInterval(() => { try { const a = new AudioContext(); const o = a.createOscillator(); const g = a.createGain(); o.connect(g); g.connect(a.destination); o.frequency.setValueAtTime(880, a.currentTime); o.frequency.setValueAtTime(440, a.currentTime + 0.5); g.gain.setValueAtTime(0.1, a.currentTime); o.start(); o.stop(a.currentTime + 1); } catch {} }, 2000);
  };
  const stopSiren = () => { clearInterval(sirenRef.current); sirenRef.current = null; };

  useEffect(() => {
    fetchSites(); fetchGuards(); fetchDeployments(); fetchPatrols(); cleanupOldRecords();
    const unsubs = [];
    unsubs.push(onSnapshot(query(collection(db, 'panic_alerts'), orderBy('createdAt', 'desc')), (s) => setPanicAlerts(s.docs.map((d) => ({ id: d.id, ...d.data() })))));
    unsubs.push(onSnapshot(query(collection(db, 'messages'), orderBy('createdAt', 'desc')), (s) => setGuardMessages(s.docs.map((d) => ({ id: d.id, ...d.data() })))));
    unsubs.push(onSnapshot(query(collection(db, 'liveliness_checks'), orderBy('checkedAt', 'desc')), (s) => setLivelinessChecks(s.docs.map((d) => ({ id: d.id, ...d.data() })))));
    return () => { unsubs.forEach((fn) => fn && fn()); stopSiren(); };
  }, []);

  useEffect(() => { activePanicAlert ? startSiren() : stopSiren(); }, [activePanicAlert]);

  const cleanupOldRecords = async () => {
    try {
      const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
      for (const col of ['patrols', 'panic_alerts']) {
        const snap = await getDocs(collection(db, col));
        for (const d of snap.docs) {
          const data = d.data();
          const t = getTimeMs(data.endedAt || data.acknowledgedAt || data.createdAt);
          if (t && t < cutoff) await deleteDoc(doc(db, col, d.id));
        }
      }
    } catch (e) { console.error('Cleanup:', e); }
  };

  const fetchSites = async () => { try { const s = await getDocs(collection(db, 'sites')); setSites(s.docs.map((d) => ({ id: d.id, ...d.data() }))); } catch {} };
  const fetchGuards = async () => { try { const s = await getDocs(collection(db, 'guards')); setGuards(s.docs.map((d) => ({ id: d.id, ...d.data() }))); } catch {} };
  const fetchDeployments = async () => { try { const s = await getDocs(query(collection(db, 'deployments'), where('status', '==', 'active'))); setDeployments(s.docs.map((d) => ({ id: d.id, ...d.data() }))); } catch {} };
  const fetchPatrols = async () => {
    try {
      const s = await getDocs(collection(db, 'patrols'));
      const list = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => getTimeMs(b.startedAt) - getTimeMs(a.startedAt));
      setPatrols(list);
    } catch {}
  };

  const handleLogout = async () => { try { await signOut(auth); navigate('/login', { replace: true }); } catch {} };

  const getWeekKey = () => { const n = new Date(); return `${n.getFullYear()}-W${Math.ceil((n.getDate() - n.getDay() + 1) / 7)}`; };
  const isShiftActive = (site) => {
    const { start: s, end: e } = (() => {
      if (!site?.shiftStart || !site?.shiftEnd) return { start: null, end: null };
      const now = new Date();
      const [sh, sm] = site.shiftStart.split(':').map(Number);
      const [eh, em] = site.shiftEnd.split(':').map(Number);
      const start = new Date(now); start.setHours(sh || 0, sm || 0, 0, 0);
      const end = new Date(now); end.setHours(eh || 0, em || 0, 0, 0);
      if (end <= start) end.setDate(end.getDate() + 1);
      return { start, end };
    })();
    if (!s || !e) return false;
    const now = new Date();
    return e > s ? (now >= s && now <= e) : (now >= s || now <= e);
  };
  const getSiteDeploymentCount = (id) => deployments.filter((d) => d.siteId === id).length;
  const getSiteActiveGuards = (id) => guards.filter((g) => g.currentSiteId === id && g.status === 'on_duty');
  const getAvailableGuards = () => guards.filter((g) => g.status === 'off_duty' && Number(g.weeklyDeployments || 0) < 10);
  const getSiteIcon = (site) => {
    const dep = getSiteDeploymentCount(site.id), req = Number(site.guards || 0);
    if (dep < req) return redIcon;
    if (isShiftActive(site)) return orangeIcon;
    return blueIcon;
  };

  const handleSaveSite = async () => {
    if (!siteFormData.name.trim() || !newSiteCoords) { showToast('Select a location and enter a site name', 'error'); return; }
    try {
      const s = { ...siteFormData, guards: Number(siteFormData.guards), patrolsPerShift: Number(siteFormData.patrolsPerShift || 0), lat: newSiteCoords.lat, lng: newSiteCoords.lng };
      const ref = await addDoc(collection(db, 'sites'), s);
      setSites((p) => [...p, { id: ref.id, ...s }]);
      setSiteFormData(emptySiteForm); setNewSiteCoords(null);
      showToast('Site saved');
    } catch { showToast('Failed to save site', 'error'); }
  };

  const handleDeleteSite = async (id) => {
    try { await deleteDoc(doc(db, 'sites', id)); setSites((p) => p.filter((s) => s.id !== id)); showToast('Site deleted'); }
    catch { showToast('Failed to delete site', 'error'); }
  };

  const openEditSiteModal = (site) => { setEditingSite(site); setEditSiteFormData({ name: site.name || '', guards: site.guards || 0, patrolsPerShift: site.patrolsPerShift || 0, shiftStart: site.shiftStart || '', shiftEnd: site.shiftEnd || '', firearms: !!site.firearms, dog: !!site.dog }); };

  const handleUpdateSite = async () => {
    if (!editingSite) return;
    try {
      const u = { ...editSiteFormData, guards: Number(editSiteFormData.guards), patrolsPerShift: Number(editSiteFormData.patrolsPerShift || 0) };
      await updateDoc(doc(db, 'sites', editingSite.id), u);
      setSites((p) => p.map((s) => s.id === editingSite.id ? { ...s, ...u } : s));
      setEditingSite(null); showToast('Site updated');
    } catch { showToast('Failed to update site', 'error'); }
  };

  const handleAddGuard = async () => {
    const { name, email, password, phone } = guardFormData;
    if (!name.trim() || !email.trim() || !password.trim() || password.length < 4 || !phone.trim()) { showToast('Please fill all fields (password min 4 chars)', 'error'); return; }
    try {
      const g = { name, email, phone, status: 'off_duty', currentSiteId: null, currentSiteName: '', weeklyDeployments: 0, shiftActive: false, patrolActive: false, actionPassword: password, createdAt: new Date().toISOString() };
      const ref = await addDoc(collection(db, 'guards'), g);
      setGuards((p) => [...p, { id: ref.id, ...g }]);
      setGuardFormData(emptyGuardForm);
      showToast(`Guard ${name} added`);
    } catch { showToast('Failed to add guard', 'error'); }
  };

  const toggleGuardSelection = (id) => setSelectedGuards((p) => p.includes(id) ? p.filter((g) => g !== id) : [...p, id]);

  const handleConfirmDeployment = async () => {
    if (!deploySite || selectedGuards.length === 0) { showToast('Select at least one guard', 'error'); return; }
    try {
      const wk = getWeekKey();
      for (const gid of selectedGuards) {
        const guard = guards.find((g) => g.id === gid); if (!guard) continue;
        const dep = Number(guard.weeklyDeployments || 0) + 1;
        await addDoc(collection(db, 'deployments'), { guardId: guard.id, guardName: guard.name, guardEmail: guard.email || '', siteId: deploySite.id, siteName: deploySite.name, deployedAt: new Date().toISOString(), weekKey: wk, status: 'active' });
        await updateDoc(doc(db, 'guards', guard.id), { weeklyDeployments: dep, status: dep >= 10 ? 'off' : 'on_duty', currentSiteId: deploySite.id, currentSiteName: deploySite.name });
      }
      await fetchGuards(); await fetchDeployments();
      setDeploySite(null); setSelectedGuards([]);
      showToast('Guards deployed');
    } catch { showToast('Deployment failed', 'error'); }
  };

  const handleUndeployGuard = async (guard) => {
    try {
      const snap = await getDocs(query(collection(db, 'deployments'), where('guardId', '==', guard.id), where('siteId', '==', guard.currentSiteId), where('status', '==', 'active')));
      for (const d of snap.docs) await updateDoc(doc(db, 'deployments', d.id), { status: 'completed', endedAt: new Date().toISOString() });
      await updateDoc(doc(db, 'guards', guard.id), { status: 'off_duty', currentSiteId: null, currentSiteName: '', shiftActive: false, patrolActive: false, activeShiftId: null, activePatrolId: null, nextPatrolAt: null });
      await fetchGuards(); await fetchDeployments();
      showToast(`${guard.name} undeployed`);
    } catch { showToast('Failed to undeploy', 'error'); }
  };

  const handleSendAdminMessage = async () => {
    if (!selectedGuardForMessage || !adminMessageText.trim()) { showToast('Select a guard and enter a message', 'error'); return; }
    try {
      setMessageSending(true);
      await addDoc(collection(db, 'admin_messages'), { guardId: selectedGuardForMessage.id, guardName: selectedGuardForMessage.name, siteId: selectedGuardForMessage.currentSiteId || '', siteName: selectedGuardForMessage.currentSiteName || '', text: adminMessageText.trim(), senderRole: 'admin', status: 'sent', createdAt: serverTimestamp() });
      setAdminMessageText(''); showToast('Message sent');
    } catch { showToast('Failed to send', 'error'); }
    finally { setMessageSending(false); }
  };

  const handleQuickReplySend = async () => {
    if (!replyingToMessage || !replyText.trim()) { showToast('Enter a reply', 'error'); return; }
    try {
      setReplySending(true);
      await addDoc(collection(db, 'admin_messages'), { guardId: replyingToMessage.guardId, guardName: replyingToMessage.guardName || '', siteId: replyingToMessage.siteId || '', siteName: replyingToMessage.siteName || '', text: replyText.trim(), senderRole: 'admin', status: 'sent', replyToMessageId: replyingToMessage.id, createdAt: serverTimestamp() });
      setReplyText(''); setReplyingToMessage(null); showToast('Reply sent');
    } catch { showToast('Failed to send reply', 'error'); }
    finally { setReplySending(false); }
  };

  const handleAcknowledgePanic = async (alert) => {
    try { await updateDoc(doc(db, 'panic_alerts', alert.id), { status: 'acknowledged', acknowledgedAt: serverTimestamp(), acknowledgedBy: auth.currentUser?.email || 'admin' }); showToast('Alert acknowledged'); }
    catch { showToast('Failed to acknowledge', 'error'); }
  };

  const MapEvents = () => { useMapEvents({ click(e) { if (activeView === 'map') setNewSiteCoords(e.latlng); } }); return null; };

  const onDutyCount = guards.filter((g) => g.status === 'on_duty').length;
  const openAlerts = panicAlerts.filter((a) => a.status === 'open').length;
  const flaggedChecks = livelinessChecks.filter((c) => c.status !== 'alert' && c.status !== 'unclear').length;

  const NAV_ITEMS = [
    { key: 'map', icon: '🗺', label: 'Map' },
    { key: 'guards', icon: '👤', label: 'Guards' },
    { key: 'patrols', icon: '🚶', label: 'Patrols' },
    { key: 'liveliness', icon: '👁', label: 'Liveliness', badge: flaggedChecks > 0 ? flaggedChecks : null },
    { key: 'messages', icon: '✉', label: 'Messages', badge: guardMessages.length > 0 ? guardMessages.length : null },
  ];
  const PAGE_TITLES = { map: 'Operations Map', guards: 'Guard Management', patrols: 'Patrol History', liveliness: 'Liveliness Checks', messages: 'Messages' };

  // ── VIEWS ────────────────────────────────────────────────────────────────
  const renderMapView = () => (
    <div>
      <div className="ad-panel">
        <div className="ad-panel-head">
          <div><div className="ad-eyebrow">Operations</div><h2 className="ad-panel-title">Live Site Map</h2><p className="ad-panel-sub">Click the map to place a new site. Markers show real-time staffing status.</p></div>
          <div className="ad-legend">
            {[['red', 'Understaffed'], ['orange', 'Shift Active'], ['blue', 'Covered']].map(([c, l]) => (
              <div key={c} className="ad-legend-item"><span className={`ad-dot ad-dot-${c}`} />{l}</div>
            ))}
          </div>
        </div>
        <div style={{ overflow: 'hidden', borderRadius: '0 0 18px 18px' }}>
          <MapContainer center={[-17.8292, 31.0522]} zoom={7} style={{ height: isMobile ? '55vh' : '68vh', width: '100%' }}>
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; OpenStreetMap contributors' />
            <MapEvents />
            {sites.map((site) => {
              const dep = getSiteDeploymentCount(site.id), req = Number(site.guards || 0), short = dep < req, shiftOn = isShiftActive(site), activeG = getSiteActiveGuards(site.id);
              return (
                <Marker key={site.id} position={[site.lat, site.lng]} icon={getSiteIcon(site)}>
                  <Popup minWidth={320} maxWidth={400}>
                    <div className="ad-popup">
                      <div className="ad-popup-head"><h3 className="ad-popup-title">{site.name}</h3><span className={`ad-chip ${short ? 'ad-chip-red' : shiftOn ? 'ad-chip-orange' : 'ad-chip-green'}`}>{short ? 'Understaffed' : shiftOn ? 'Active' : 'Covered'}</span></div>
                      <div className="ad-popup-grid">
                        {[['Required', req], ['Deployed', dep], ['Patrols', site.patrolsPerShift || 0], ['Shift', `${site.shiftStart || '--'} – ${site.shiftEnd || '--'}`]].map(([l, v]) => (
                          <div key={l} className="ad-popup-stat"><span>{l}</span><strong>{v}</strong></div>
                        ))}
                      </div>
                      <div className="ad-popup-row"><span className="ad-popup-label">Equipment</span><span className="ad-popup-val">{[site.firearms && 'Firearm', site.dog && 'K9'].filter(Boolean).join(' · ') || 'Standard'}</span></div>
                      <div className="ad-popup-section">
                        <div className="ad-popup-label">Deployed Guards ({activeG.length})</div>
                        {activeG.length === 0 ? <div className="ad-popup-empty">None deployed</div> : activeG.map((g) => (
                          <div key={g.id} className="ad-popup-guard-row">
                            <div className="ad-popup-guard-avatar">{g.name.charAt(0)}</div>
                            <div><div className="ad-popup-guard-name">{g.name}</div><div className="ad-popup-guard-sub">{g.shiftActive ? '🟢 On Shift' : '⚫ Off Shift'}</div></div>
                            <button className="ad-btn-sm-danger" onClick={() => handleUndeployGuard(g)}>Undeploy</button>
                          </div>
                        ))}
                      </div>
                      <div className="ad-popup-actions">
                        <button className="ad-btn-sm-primary" onClick={() => { setDeploySite(site); setSelectedGuards([]); }}>Deploy</button>
                        <button className="ad-btn-sm-secondary" onClick={() => openEditSiteModal(site)}>Edit</button>
                        <button className="ad-btn-sm-danger" onClick={() => handleDeleteSite(site.id)}>Delete</button>
                      </div>
                    </div>
                  </Popup>
                </Marker>
              );
            })}
            {newSiteCoords && (
              <Popup position={newSiteCoords} onClose={() => setNewSiteCoords(null)} minWidth={290}>
                <div className="ad-popup">
                  <h4 className="ad-popup-form-title">New Site</h4>
                  <input className="ad-popup-input" placeholder="Site name" value={siteFormData.name} onChange={(e) => setSiteFormData({ ...siteFormData, name: e.target.value })} />
                  <input className="ad-popup-input" type="number" placeholder="Guards required" value={siteFormData.guards} onChange={(e) => setSiteFormData({ ...siteFormData, guards: e.target.value })} />
                  <input className="ad-popup-input" type="number" placeholder="Patrols per shift" value={siteFormData.patrolsPerShift} onChange={(e) => setSiteFormData({ ...siteFormData, patrolsPerShift: e.target.value })} />
                  <div className="ad-popup-time-row">
                    <input className="ad-popup-input" type="time" value={siteFormData.shiftStart} onChange={(e) => setSiteFormData({ ...siteFormData, shiftStart: e.target.value })} />
                    <input className="ad-popup-input" type="time" value={siteFormData.shiftEnd} onChange={(e) => setSiteFormData({ ...siteFormData, shiftEnd: e.target.value })} />
                  </div>
                  <label className="ad-check-row"><input type="checkbox" checked={siteFormData.firearms} onChange={(e) => setSiteFormData({ ...siteFormData, firearms: e.target.checked })} /> Firearms</label>
                  <label className="ad-check-row"><input type="checkbox" checked={siteFormData.dog} onChange={(e) => setSiteFormData({ ...siteFormData, dog: e.target.checked })} /> K9 Dog</label>
                  <button className="ad-btn-sm-primary" style={{ width: '100%', marginTop: 8, padding: '10px 12px' }} onClick={handleSaveSite}>Save Site</button>
                </div>
              </Popup>
            )}
          </MapContainer>
        </div>
      </div>
    </div>
  );

  const renderGuardsView = () => (
    <div className={isMobile ? 'ad-stack' : 'ad-two-col'}>
      <div className={`ad-card ${!isMobile ? 'ad-card-sticky' : ''}`}>
        <div className="ad-card-head"><h3>Add Guard</h3><span className="ad-card-badge">Quick entry</span></div>
        <div className="ad-form-stack">
          {[['Full Name', 'text', 'name'], ['Email', 'email', 'email'], ['Phone', 'text', 'phone']].map(([label, type, key]) => (
            <div key={key}><label className="ad-field-label">{label}</label><input className="ad-input" type={type} placeholder={label} value={guardFormData[key]} onChange={(e) => setGuardFormData({ ...guardFormData, [key]: key === 'phone' ? e.target.value.replace(/\D/g, '') : e.target.value })} /></div>
          ))}
          <div><label className="ad-field-label">Action PIN</label><input className="ad-input" type="password" placeholder="Min 4 characters" value={guardFormData.password} onChange={(e) => setGuardFormData({ ...guardFormData, password: e.target.value })} /></div>
          <button className="ad-btn-primary" onClick={handleAddGuard}>Add Guard</button>
        </div>
      </div>
      <div className="ad-card">
        <div className="ad-card-head"><h3>All Guards</h3><span className="ad-card-badge">{guards.length} registered</span></div>
        {guards.length === 0 ? <div className="ad-empty-state"><div className="ad-empty-icon">👤</div><p>No guards yet</p></div> : (
          <div className="ad-guard-grid">
            {guards.map((g) => (
              <div key={g.id} className="ad-guard-card">
                <div className="ad-guard-card-top">
                  <div className="ad-guard-avatar">{(g.name || 'G').split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()}</div>
                  <div className="ad-guard-info"><div className="ad-guard-name">{g.name}</div><div className="ad-guard-email">{g.email || 'No email'}</div><div className="ad-guard-phone">{g.phone || 'No phone'}</div></div>
                  <span className={`ad-status-badge ${g.status === 'on_duty' ? 'ad-status-on' : g.status === 'off' ? 'ad-status-off' : 'ad-status-idle'}`}>{g.status === 'on_duty' ? 'On Duty' : g.status === 'off' ? 'Off' : 'Off Duty'}</span>
                </div>
                <div className="ad-guard-meta">
                  <div className="ad-meta-item"><span>Site</span><strong>{g.currentSiteName || 'Unassigned'}</strong></div>
                  <div className="ad-meta-item"><span>Shift</span><strong>{g.shiftActive ? '🟢 Active' : '⚫ Off'}</strong></div>
                  <div className="ad-meta-item"><span>Patrol</span><strong>{g.patrolActive ? '🚶 Active' : '—'}</strong></div>
                  <div className="ad-meta-item"><span>This Week</span><strong>{g.weeklyDeployments || 0} deploys</strong></div>
                </div>
                {(() => { const lc = livelinessChecks.find((c) => c.guardId === g.id); return lc ? (
                  <div className="ad-guard-liveness-row">
                    <span className="ad-liveness-label">Last Check</span>
                    <span className={`ad-chip ${lc.status === 'alert' ? 'ad-chip-green' : lc.status === 'drowsy' ? 'ad-chip-orange' : 'ad-chip-red'}`}>{lc.status}</span>
                    <span className="ad-liveness-time">{formatDateTime(lc.checkedAt)}</span>
                  </div>
                ) : null; })()}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const renderPatrolsView = () => (
    <div>
      <div className="ad-panel">
        <div className="ad-panel-head"><div><div className="ad-eyebrow">Patrol Records</div><h2 className="ad-panel-title">Patrol History</h2><p className="ad-panel-sub">Review completed and active patrols. Click View Path to see GPS route.</p></div><span className="ad-card-badge" style={{ alignSelf: 'flex-start' }}>{patrols.length} records</span></div>
        {patrols.length === 0 ? <div className="ad-empty-state" style={{ margin: '20px 0' }}><div className="ad-empty-icon">🗺</div><p>No patrol records yet</p></div> : (
          isMobile ? (
            <div style={{ padding: '8px 16px' }}>
              {patrols.map((p) => (
                <div key={p.id} style={{ padding: '12px 0', borderBottom: '1px solid #f1f5f9' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <div><div className="ad-row-main">{p.guardName || 'Unknown'}</div><div className="ad-row-sub">{p.siteName || 'Unknown site'}</div></div>
                    <span className={`ad-chip ${p.status === 'completed' ? 'ad-chip-green' : 'ad-chip-orange'}`}>{p.status || 'unknown'}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 11, color: '#94a3b8' }}>{formatDateTime(p.startedAt)} · {p.durationMinutes != null ? `${p.durationMinutes} min` : '—'}</span>
                    <button className="ad-btn-sm-secondary" onClick={() => setSelectedPatrol(p)}>View Path</button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <div className="ad-table-head"><div>Guard</div><div>Site</div><div>Started</div><div>Duration</div><div>Status</div><div style={{ textAlign: 'right' }}>Action</div></div>
              {patrols.map((p) => (
                <div key={p.id} className="ad-table-row">
                  <div><div className="ad-row-main">{p.guardName || 'Unknown'}</div><div className="ad-row-sub">{p.guardId?.slice(0, 8)}…</div></div>
                  <div><div className="ad-row-main">{p.siteName || 'Unknown'}</div></div>
                  <div><div className="ad-row-main" style={{ fontSize: 12 }}>{formatDateTime(p.startedAt)}</div></div>
                  <div><div className="ad-row-main">{p.durationMinutes != null ? `${p.durationMinutes} min` : '—'}</div></div>
                  <div><span className={`ad-chip ${p.status === 'completed' ? 'ad-chip-green' : 'ad-chip-orange'}`}>{p.status || 'unknown'}</span></div>
                  <div style={{ textAlign: 'right' }}><button className="ad-btn-sm-secondary" onClick={() => setSelectedPatrol(p)}>View Path</button></div>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );

  const renderLivelinessView = () => {
    const groupedByGuard = guards.map((g) => ({
      guard: g,
      checks: livelinessChecks.filter((c) => c.guardId === g.id).sort((a, b) => getTimeMs(b.checkedAt) - getTimeMs(a.checkedAt)),
    })).filter((x) => x.checks.length > 0);

    return (
      <div>
        <div className="ad-panel">
          <div className="ad-panel-head">
            <div><div className="ad-eyebrow">AI Monitoring</div><h2 className="ad-panel-title">Liveliness Checks</h2><p className="ad-panel-sub">AI-powered alertness analysis performed randomly twice per shift.</p></div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignSelf: 'flex-start' }}>
              <span className="ad-card-badge">{livelinessChecks.length} total</span>
              {flaggedChecks > 0 && <span className="ad-card-badge" style={{ background: '#fee2e2', color: '#dc2626' }}>{flaggedChecks} flagged</span>}
            </div>
          </div>
          {livelinessChecks.length === 0 ? (
            <div className="ad-empty-state" style={{ margin: '30px 0' }}><div className="ad-empty-icon">👁</div><p>No liveliness checks yet. They occur automatically during guard shifts.</p></div>
          ) : (
            <div style={{ padding: '0 16px 16px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 10, margin: '16px 0' }}>
                {[['Alert', livelinessChecks.filter((c) => c.status === 'alert').length, '#15803d', '#dcfce7'], ['Drowsy', livelinessChecks.filter((c) => c.status === 'drowsy').length, '#b45309', '#fef3c7'], ['Possibly Impaired', livelinessChecks.filter((c) => c.status === 'possibly_impaired').length, '#dc2626', '#fee2e2'], ['Unclear', livelinessChecks.filter((c) => c.status === 'unclear').length, '#64748b', '#f1f5f9']].map(([l, v, col, bg]) => (
                  <div key={l} style={{ background: bg, borderRadius: 12, padding: '12px 14px', border: `1px solid ${col}33` }}>
                    <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: col, marginBottom: 4 }}>{l}</div>
                    <div style={{ fontSize: 24, fontWeight: 800, color: col }}>{v}</div>
                  </div>
                ))}
              </div>
              {groupedByGuard.length > 0 ? groupedByGuard.map(({ guard, checks }) => (
                <div key={guard.id} style={{ marginBottom: 18 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, paddingBottom: 8, borderBottom: '1px solid #f1f5f9' }}>
                    <div style={{ width: 34, height: 34, borderRadius: 10, background: '#0f2040', color: '#fff', fontSize: 12, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{(guard.name || 'G').split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()}</div>
                    <div><div style={{ fontSize: 14, fontWeight: 800, color: '#0f172a' }}>{guard.name}</div><div style={{ fontSize: 11, color: '#94a3b8' }}>{guard.currentSiteName || 'Unassigned'} · {checks.length} checks</div></div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {checks.map((c) => (
                      <div key={c.id} onClick={() => setSelectedLiveliness(c)} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 14px', background: '#f8fafc', border: `1px solid ${c.status === 'alert' ? '#86efac' : c.status === 'drowsy' ? '#fcd34d' : c.status === 'possibly_impaired' ? '#fca5a5' : '#e2e8f0'}`, borderRadius: 12, cursor: 'pointer', transition: 'all 0.15s' }}>
                        <div style={{ fontSize: 20 }}>{c.status === 'alert' ? '✅' : c.status === 'drowsy' ? '😴' : c.status === 'possibly_impaired' ? '🚨' : '❓'}</div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>{c.summary || 'No summary'}</div>
                          <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>{formatDateTime(c.checkedAt)} · Confidence: {c.confidence}%</div>
                        </div>
                        <span className={`ad-chip ${c.status === 'alert' ? 'ad-chip-green' : c.status === 'drowsy' ? 'ad-chip-orange' : 'ad-chip-red'}`}>{c.status}</span>
                        <span style={{ fontSize: 16, color: '#94a3b8' }}>›</span>
                      </div>
                    ))}
                  </div>
                </div>
              )) : livelinessChecks.map((c) => (
                <div key={c.id} onClick={() => setSelectedLiveliness(c)} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 12, cursor: 'pointer', marginBottom: 8 }}>
                  <div style={{ fontSize: 20 }}>{c.status === 'alert' ? '✅' : c.status === 'drowsy' ? '😴' : c.status === 'possibly_impaired' ? '🚨' : '❓'}</div>
                  <div style={{ flex: 1 }}><div style={{ fontSize: 13, fontWeight: 700 }}>{c.guardName} — {c.summary}</div><div style={{ fontSize: 11, color: '#94a3b8' }}>{formatDateTime(c.checkedAt)}</div></div>
                  <span className={`ad-chip ${c.status === 'alert' ? 'ad-chip-green' : c.status === 'drowsy' ? 'ad-chip-orange' : 'ad-chip-red'}`}>{c.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderMessagesView = () => (
    <div className={isMobile ? 'ad-stack' : 'ad-two-col'}>
      <div className={`ad-card ${!isMobile ? 'ad-card-sticky' : ''}`}>
        <div className="ad-card-head"><h3>{replyingToMessage ? 'Quick Reply' : 'New Message'}</h3><span className="ad-card-badge">{replyingToMessage ? 'Reply mode' : 'To guard'}</span></div>
        {replyingToMessage ? (
          <div className="ad-form-stack">
            <div className="ad-reply-preview">
              <div className="ad-reply-label">Replying to {replyingToMessage.guardName}</div>
              <div className="ad-reply-bubble">"{replyingToMessage.text}"</div>
            </div>
            <textarea className="ad-textarea" placeholder="Type reply…" value={replyText} onChange={(e) => setReplyText(e.target.value)} />
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="ad-btn-secondary" style={{ flex: 1 }} onClick={() => { setReplyingToMessage(null); setReplyText(''); }}>Cancel</button>
              <button className="ad-btn-primary" style={{ flex: 1 }} onClick={handleQuickReplySend} disabled={replySending}>{replySending ? 'Sending…' : 'Send Reply'}</button>
            </div>
          </div>
        ) : (
          <div className="ad-form-stack">
            <div><label className="ad-field-label">Select Guard</label>
              <select className="ad-input" value={selectedGuardForMessage?.id || ''} onChange={(e) => setSelectedGuardForMessage(guards.find((g) => g.id === e.target.value) || null)}>
                <option value="">Choose…</option>
                {guards.map((g) => <option key={g.id} value={g.id}>{g.name} — {g.currentSiteName || 'Unassigned'}</option>)}
              </select>
            </div>
            <div><label className="ad-field-label">Message</label><textarea className="ad-textarea" placeholder="Write your message…" value={adminMessageText} onChange={(e) => setAdminMessageText(e.target.value)} /></div>
            <button className="ad-btn-primary" onClick={handleSendAdminMessage} disabled={messageSending}>{messageSending ? 'Sending…' : 'Send Message'}</button>
          </div>
        )}
      </div>
      <div className="ad-card">
        <div className="ad-card-head"><h3>Guard Messages</h3><span className="ad-card-badge">{guardMessages.length} total</span></div>
        {guardMessages.length === 0 ? <div className="ad-empty-state"><div className="ad-empty-icon">✉</div><p>No messages yet</p></div> : (
          <div className="ad-msg-feed">
            {guardMessages.map((m) => (
              <div key={m.id} className="ad-msg-card">
                <div className="ad-msg-top">
                  <div className="ad-msg-avatar">{(m.guardName || 'G').charAt(0)}</div>
                  <div className="ad-msg-meta"><div className="ad-msg-name">{m.guardName || 'Unknown'}</div><div className="ad-msg-site">{m.siteName || 'No site'} · {formatDateTime(m.createdAt)}</div></div>
                  <button className="ad-btn-sm-primary" onClick={() => { setReplyingToMessage(m); setSelectedGuardForMessage(guards.find((g) => g.id === m.guardId) || null); }}>Reply</button>
                </div>
                <div className="ad-msg-text">{m.text}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  // ── LAYOUT ─────────────────────────────────────────────────────────────────
  const renderContent = () => (
    <div className="ad-fade">
      {activeView === 'map' && renderMapView()}
      {activeView === 'guards' && renderGuardsView()}
      {activeView === 'patrols' && renderPatrolsView()}
      {activeView === 'liveliness' && renderLivelinessView()}
      {activeView === 'messages' && renderMessagesView()}
    </div>
  );

  return (
    <div style={{ fontFamily: "-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif", WebkitFontSmoothing: 'antialiased', minHeight: '100vh' }}>
      <style>{ADMIN_CSS}</style>

      {/* DESKTOP */}
      <div className="ad-shell">
        <aside className="ad-sidebar">
          <div className="ad-sidebar-brand">
            <img src={LOGO_SRC} alt="OneGuard" className="ad-sidebar-logo" />
            <div><div className="ad-sidebar-name">OneGuard</div><div className="ad-sidebar-role">Admin Control</div></div>
          </div>
          <div className="ad-sidebar-kpis">
            {[['Sites', sites.length, false], ['Guards', guards.length, false], ['On Duty', onDutyCount, false], ['SOS', openAlerts, openAlerts > 0]].map(([l, v, warn]) => (
              <div key={l} className={`ad-kpi ${warn ? 'ad-kpi-warn' : ''}`}><span className="ad-kpi-num">{v}</span><span className="ad-kpi-lbl">{l}</span></div>
            ))}
          </div>
          <nav className="ad-sidebar-nav">
            {NAV_ITEMS.map(({ key, icon, label, badge }) => (
              <button key={key} className={`ad-nav-btn ${activeView === key ? 'ad-nav-btn-active' : ''}`} onClick={() => setActiveView(key)}>
                <span className="ad-nav-icon">{icon}</span>
                <span className="ad-nav-label">{label}</span>
                {badge && <span className="ad-nav-badge">{badge}</span>}
              </button>
            ))}
          </nav>
          <button className="ad-sidebar-logout" onClick={handleLogout}>Sign Out</button>
        </aside>

        <main className="ad-main">
          <header className="ad-topbar">
            <div>
              <div className="ad-topbar-title">{PAGE_TITLES[activeView]}</div>
              <div className="ad-topbar-sub">{new Date().toLocaleDateString('en-ZA', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</div>
            </div>
            <div className="ad-topbar-alerts">
              {openAlerts > 0 && <div className="ad-alert-pill ad-alert-sos">🚨 {openAlerts} Active SOS Alert{openAlerts > 1 ? 's' : ''}</div>}
              {flaggedChecks > 0 && <div className="ad-alert-pill ad-alert-warn">⚠ {flaggedChecks} Liveliness Flag{flaggedChecks > 1 ? 's' : ''}</div>}
            </div>
          </header>
          <div className="ad-content">{renderContent()}</div>
        </main>
      </div>

      {/* MOBILE */}
      <div className="ad-mobile-shell">
        <header className="ad-mobile-topbar">
          <div className="ad-mobile-brand">
            <img src={LOGO_SRC} alt="OneGuard" className="ad-mobile-logo" />
            <div><div className="ad-mobile-title">OneGuard</div><div className="ad-mobile-sub">Admin Control</div></div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {openAlerts > 0 && <div style={{ background: '#fee2e2', color: '#dc2626', borderRadius: 20, padding: '4px 10px', fontSize: 11, fontWeight: 800 }}>🚨 {openAlerts}</div>}
            <button style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8, padding: '7px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer', color: 'rgba(255,255,255,0.6)' }} onClick={handleLogout}>Sign Out</button>
          </div>
        </header>
        <main style={{ padding: '14px 14px 80px' }}>{renderContent()}</main>
        <nav className="ad-mobile-nav">
          {NAV_ITEMS.map(({ key, icon, label, badge }) => (
            <button key={key} className={`ad-mobile-nav-btn ${activeView === key ? 'ad-mobile-nav-active' : ''}`} onClick={() => setActiveView(key)}>
              <span style={{ fontSize: 19, lineHeight: 1, position: 'relative' }}>
                {icon}
                {badge && <span style={{ position: 'absolute', top: -4, right: -6, background: '#ef4444', color: '#fff', borderRadius: '50%', width: 14, height: 14, fontSize: 8, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{badge}</span>}
              </span>
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>

      {/* DEPLOY MODAL */}
      {deploySite && (
        <div className="ad-overlay">
          <div className="ad-modal">
            <div className="ad-modal-head"><div><div className="ad-modal-eyebrow">Deploy Guards</div><h2 className="ad-modal-title">{deploySite.name}</h2></div><button className="ad-modal-close" onClick={() => { setDeploySite(null); setSelectedGuards([]); }}>✕</button></div>
            <p className="ad-modal-sub">Select off-duty guards to deploy to this site.</p>
            <div className="ad-guard-select-list">
              {getAvailableGuards().length === 0 ? <div className="ad-empty-state"><p>No available guards</p></div> : getAvailableGuards().map((g) => (
                <label key={g.id} className={`ad-guard-select-row ${selectedGuards.includes(g.id) ? 'selected' : ''}`}>
                  <input type="checkbox" checked={selectedGuards.includes(g.id)} onChange={() => toggleGuardSelection(g.id)} />
                  <div className="ad-guard-select-avatar">{g.name.charAt(0)}</div>
                  <div><div className="ad-guard-select-name">{g.name}</div><div className="ad-guard-select-sub">{g.email} · {g.weeklyDeployments || 0} this week</div></div>
                </label>
              ))}
            </div>
            <div className="ad-modal-actions"><button className="ad-btn-secondary" onClick={() => { setDeploySite(null); setSelectedGuards([]); }}>Cancel</button><button className="ad-btn-primary" onClick={handleConfirmDeployment}>Deploy {selectedGuards.length > 0 ? `(${selectedGuards.length})` : ''}</button></div>
          </div>
        </div>
      )}

      {/* EDIT SITE MODAL */}
      {editingSite && (
        <div className="ad-overlay">
          <div className="ad-modal">
            <div className="ad-modal-head"><div><div className="ad-modal-eyebrow">Edit Site</div><h2 className="ad-modal-title">{editingSite.name}</h2></div><button className="ad-modal-close" onClick={() => setEditingSite(null)}>✕</button></div>
            <div className="ad-form-stack" style={{ marginBottom: 20 }}>
              <div><label className="ad-field-label">Site Name</label><input className="ad-input" value={editSiteFormData.name} onChange={(e) => setEditSiteFormData({ ...editSiteFormData, name: e.target.value })} /></div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div><label className="ad-field-label">Guards Required</label><input className="ad-input" type="number" value={editSiteFormData.guards} onChange={(e) => setEditSiteFormData({ ...editSiteFormData, guards: e.target.value })} /></div>
                <div><label className="ad-field-label">Patrols / Shift</label><input className="ad-input" type="number" value={editSiteFormData.patrolsPerShift} onChange={(e) => setEditSiteFormData({ ...editSiteFormData, patrolsPerShift: e.target.value })} /></div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div><label className="ad-field-label">Shift Start</label><input className="ad-input" type="time" value={editSiteFormData.shiftStart} onChange={(e) => setEditSiteFormData({ ...editSiteFormData, shiftStart: e.target.value })} /></div>
                <div><label className="ad-field-label">Shift End</label><input className="ad-input" type="time" value={editSiteFormData.shiftEnd} onChange={(e) => setEditSiteFormData({ ...editSiteFormData, shiftEnd: e.target.value })} /></div>
              </div>
              <label className="ad-check-row"><input type="checkbox" checked={editSiteFormData.firearms} onChange={(e) => setEditSiteFormData({ ...editSiteFormData, firearms: e.target.checked })} /> Firearms required</label>
              <label className="ad-check-row"><input type="checkbox" checked={editSiteFormData.dog} onChange={(e) => setEditSiteFormData({ ...editSiteFormData, dog: e.target.checked })} /> Guard dog required</label>
            </div>
            <div className="ad-modal-actions"><button className="ad-btn-secondary" onClick={() => setEditingSite(null)}>Cancel</button><button className="ad-btn-primary" onClick={handleUpdateSite}>Save</button></div>
          </div>
        </div>
      )}

      {/* PATROL PATH MODAL */}
      {selectedPatrol && (
        <div className="ad-overlay">
          <div className="ad-modal ad-modal-lg">
            <div className="ad-modal-head"><div><div className="ad-modal-eyebrow">Patrol Route</div><h2 className="ad-modal-title">{selectedPatrol.siteName || 'Patrol'}</h2></div><button className="ad-modal-close" onClick={() => setSelectedPatrol(null)}>✕</button></div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 10, marginBottom: 16 }}>
              {[['Guard', selectedPatrol.guardName || 'Unknown'], ['Duration', selectedPatrol.durationMinutes != null ? `${selectedPatrol.durationMinutes} min` : '—'], ['GPS Points', selectedPatrol.path?.length || 0]].map(([l, v]) => (
                <div key={l} className="ad-summary-stat"><div className="ad-summary-label">{l}</div><div className="ad-summary-val">{v}</div></div>
              ))}
            </div>
            <div style={{ borderRadius: 14, overflow: 'hidden', border: '1px solid #e2e8f0' }}>
              <MapContainer center={selectedPatrol.path?.length ? [selectedPatrol.path[0].lat, selectedPatrol.path[0].lng] : [-26.1052, 28.0569]} zoom={15} style={{ height: isMobile ? 300 : 460, width: '100%' }}>
                <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; OpenStreetMap contributors' />
                {selectedPatrol.path?.length > 0 && (<><Marker position={[selectedPatrol.path[0].lat, selectedPatrol.path[0].lng]} /><Polyline positions={selectedPatrol.path.map((p) => [p.lat, p.lng])} color="#0f2040" weight={3} /><Marker position={[selectedPatrol.path[selectedPatrol.path.length - 1].lat, selectedPatrol.path[selectedPatrol.path.length - 1].lng]} /></>)}
              </MapContainer>
            </div>
          </div>
        </div>
      )}

      {/* LIVELINESS DETAIL MODAL */}
      {selectedLiveliness && (
        <div className="ad-overlay">
          <div className="ad-modal">
            <div className="ad-modal-head"><div><div className="ad-modal-eyebrow">Liveliness Check Detail</div><h2 className="ad-modal-title">{selectedLiveliness.guardName}</h2></div><button className="ad-modal-close" onClick={() => setSelectedLiveliness(null)}>✕</button></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 16, background: selectedLiveliness.status === 'alert' ? '#dcfce7' : selectedLiveliness.status === 'drowsy' ? '#fef3c7' : '#fee2e2', borderRadius: 14 }}>
                <div style={{ fontSize: 36 }}>{selectedLiveliness.status === 'alert' ? '✅' : selectedLiveliness.status === 'drowsy' ? '😴' : selectedLiveliness.status === 'possibly_impaired' ? '🚨' : '❓'}</div>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: '#0f172a' }}>{selectedLiveliness.status?.replace('_', ' ').toUpperCase()}</div>
                  <div style={{ fontSize: 13, color: '#475569', marginTop: 2, lineHeight: 1.4 }}>{selectedLiveliness.summary}</div>
                </div>
              </div>
              {[['Guard', selectedLiveliness.guardName], ['Site', selectedLiveliness.siteName || 'Unknown'], ['Time', formatDateTime(selectedLiveliness.checkedAt)], ['Confidence', `${selectedLiveliness.confidence || 0}%`], ['Eyes Open', selectedLiveliness.eyesOpen ? 'Yes' : 'No'], ['Head Position', selectedLiveliness.headPosition || '—'], ['Recommendation', selectedLiveliness.recommendation || '—']].map(([l, v]) => (
                <div key={l} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                  <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600 }}>{l}</span>
                  <span style={{ fontSize: 13, color: '#0f172a', fontWeight: 700 }}>{v}</span>
                </div>
              ))}
              {selectedLiveliness.flags?.length > 0 && (
                <div style={{ background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 12, padding: 12, fontSize: 12, color: '#b45309', fontWeight: 600 }}>⚠ Flags: {selectedLiveliness.flags.join(', ')}</div>
              )}
            </div>
            <div className="ad-modal-actions" style={{ marginTop: 16 }}><button className="ad-btn-primary" onClick={() => setSelectedLiveliness(null)}>Close</button></div>
          </div>
        </div>
      )}

      {/* PANIC ALERT */}
      {activePanicAlert && (
        <div className="ad-panic-overlay">
          <div className="ad-panic-card">
            <div className="ad-panic-header"><div style={{ fontSize: 28, marginBottom: 4 }}>🚨</div><div className="ad-panic-header-title">EMERGENCY SOS ALERT</div><div className="ad-panic-header-sub">Immediate response required</div></div>
            <div className="ad-panic-body">
              {[['Guard', activePanicAlert.guardName || 'Unknown'], ['Site', activePanicAlert.siteName || 'Unknown'], ['Time', formatDateTime(activePanicAlert.createdAt)], ['Location', activePanicAlert.coords ? `${activePanicAlert.coords.lat?.toFixed?.(5)}, ${activePanicAlert.coords.lng?.toFixed?.(5)}` : 'Unavailable']].map(([l, v]) => (
                <div key={l} className="ad-panic-row"><span className="ad-panic-label">{l}</span><span className="ad-panic-val">{v}</span></div>
              ))}
              <div className="ad-panic-msg">{activePanicAlert.message || 'Emergency alert triggered.'}</div>
            </div>
            <div className="ad-panic-footer"><button className="ad-panic-ack" onClick={() => handleAcknowledgePanic(activePanicAlert)}>Acknowledge Alert</button></div>
          </div>
        </div>
      )}

      {/* TOAST */}
      {toast && <div className={`ad-toast ${toast.variant === 'error' ? 'ad-toast-error' : 'ad-toast-success'}`}>{toast.text}</div>}
    </div>
  );
}
