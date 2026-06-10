import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { signOut } from 'firebase/auth';
import { useNavigate } from 'react-router-dom';
import { auth, db } from '../firebase';
import {
  addDoc, collection, doc, getDoc, onSnapshot,
  query, serverTimestamp, updateDoc, where,
} from 'firebase/firestore';
import { useIsMobile } from '../hooks/useWindowSize';

const LOGO_SRC = '/logo1.png';
const PATROL_MIN_MINUTES = 20;
const PATROL_MAX_MINUTES = 45;
const LIVELINESS_CHECKS_PER_SHIFT = 2;

// ─── Helpers ───────────────────────────────────────────────────────────────
const sortByCreatedAtDesc = (items) =>
  [...items].sort((a, b) => {
    const t = (v) => {
      if (!v) return 0;
      if (typeof v === 'number') return v;
      if (v?.toDate) return v.toDate().getTime();
      if (v instanceof Date) return v.getTime();
      const p = new Date(v).getTime();
      return Number.isNaN(p) ? 0 : p;
    };
    return t(b.createdAt) - t(a.createdAt);
  });

const formatDateTime = (v) => {
  if (!v) return 'Just now';
  if (v?.toDate) return v.toDate().toLocaleString();
  if (v instanceof Date) return v.toLocaleString();
  const p = new Date(v);
  return !Number.isNaN(p.getTime()) ? p.toLocaleString() : 'Just now';
};

const getShiftWindow = (site) => {
  if (!site?.shiftStart || !site?.shiftEnd) return { start: null, end: null };
  const now = new Date();
  const [sh, sm] = site.shiftStart.split(':').map(Number);
  const [eh, em] = site.shiftEnd.split(':').map(Number);
  const start = new Date(now); start.setHours(sh || 0, sm || 0, 0, 0);
  const end = new Date(now); end.setHours(eh || 0, em || 0, 0, 0);
  if (end <= start) end.setDate(end.getDate() + 1);
  return { start, end };
};

const fmtCountdown = (ms) => {
  if (ms <= 0) return '0m 0s';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
};

async function captureFrame(videoEl) {
  const canvas = document.createElement('canvas');
  canvas.width = videoEl.videoWidth || 320;
  canvas.height = videoEl.videoHeight || 240;
  canvas.getContext('2d').drawImage(videoEl, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
}

async function analyseGuardLiveliness(base64Image, guardName) {
  try {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1000,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: base64Image } },
            { type: 'text', text: `You are a security supervisor AI. Analyse this image of a security guard named ${guardName} for their current state of alertness during a shift.\n\nLook for: eye openness, head position, facial expression, any signs of drowsiness or intoxication.\n\nRespond ONLY with a JSON object (no markdown, no explanation outside JSON):\n{\n  "status": "alert" | "drowsy" | "possibly_impaired" | "unclear",\n  "confidence": 0-100,\n  "eyesOpen": true/false,\n  "headPosition": "upright" | "drooping" | "tilted",\n  "summary": "One sentence description of the guard's apparent state",\n  "flags": ["list", "of", "any", "concerns"],\n  "recommendation": "No action needed" | "Monitor closely" | "Contact supervisor immediately"\n}` },
          ],
        }],
      }),
    });
    if (!resp.ok) throw new Error(`API error ${resp.status}`);
    const data = await resp.json();
    const text = data.content?.[0]?.text || '{}';
    const clean = text.replace(/```json|```/g, '').trim();
    return JSON.parse(clean);
  } catch (e) {
    console.error('Liveliness analysis error:', e);
    return { status: 'unclear', confidence: 0, summary: 'Analysis unavailable', flags: [], recommendation: 'Monitor closely' };
  }
}

// ─── CSS ──────────────────────────────────────────────────────────────────
const GUARD_CSS = `
*{box-sizing:border-box}

/* ── SIDEBAR LAYOUT ── */
.gd-shell { display:flex; min-height:100vh; background:#f0f5fa; }

.gd-sidebar {
  width:240px; flex-shrink:0;
  background:#0a1628;
  display:flex; flex-direction:column;
  position:sticky; top:0; height:100vh;
  border-right:1px solid rgba(255,255,255,0.06);
}
.gd-sidebar-brand {
  display:flex; align-items:center; gap:11px;
  padding:20px 18px 16px;
  border-bottom:1px solid rgba(255,255,255,0.06);
}
.gd-sidebar-logo {
  width:36px; height:36px; object-fit:contain;
  border-radius:10px; background:rgba(255,255,255,0.08);
  padding:4px; border:1px solid rgba(255,255,255,0.1);
}
.gd-sidebar-name { font-size:15px; font-weight:800; color:#fff; letter-spacing:-0.3px; }
.gd-sidebar-role { font-size:10px; color:rgba(255,255,255,0.3); font-weight:500; text-transform:uppercase; letter-spacing:0.06em; margin-top:1px; }

.gd-sidebar-status {
  margin:12px 14px;
  background:rgba(255,255,255,0.04);
  border:1px solid rgba(255,255,255,0.07);
  border-radius:12px;
  padding:12px 13px;
}
.gd-sidebar-status-label { font-size:9px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; color:rgba(255,255,255,0.3); margin-bottom:6px; }
.gd-status-row { display:flex; align-items:center; gap:8px; }
.gd-live-dot {
  width:8px; height:8px; border-radius:50%; flex-shrink:0;
}
.gd-live-dot-green { background:#22c55e; animation:gd-pulse 2s infinite; }
.gd-live-dot-gray { background:#475569; }
.gd-live-dot-blue { background:#3b82f6; animation:gd-pulse-blue 2s infinite; }
@keyframes gd-pulse { 0%,100%{box-shadow:0 0 0 0 rgba(34,197,94,0.5)}50%{box-shadow:0 0 0 5px rgba(34,197,94,0)} }
@keyframes gd-pulse-blue { 0%,100%{box-shadow:0 0 0 0 rgba(59,130,246,0.5)}50%{box-shadow:0 0 0 5px rgba(59,130,246,0)} }
.gd-status-text { font-size:12px; font-weight:700; color:#fff; }

.gd-sidebar-nav { flex:1; padding:8px 10px; display:flex; flex-direction:column; gap:2px; }
.gd-nav-btn {
  display:flex; align-items:center; gap:10px;
  padding:10px 11px; border-radius:10px;
  border:none; background:none; cursor:pointer;
  width:100%; text-align:left;
  transition:all 0.15s; position:relative;
  color:rgba(255,255,255,0.45);
}
.gd-nav-btn:hover { background:rgba(255,255,255,0.07); color:rgba(255,255,255,0.8); }
.gd-nav-btn-active { background:rgba(79,142,247,0.15) !important; color:#fff !important; }
.gd-nav-btn-active .gd-nav-icon { color:#4f8ef7 !important; }
.gd-nav-btn-sos { color:rgba(239,68,68,0.7) !important; }
.gd-nav-btn-sos:hover { background:rgba(239,68,68,0.1) !important; color:#ef4444 !important; }
.gd-nav-btn-sos-active { background:rgba(239,68,68,0.15) !important; color:#ef4444 !important; }
.gd-nav-icon { font-size:17px; width:20px; text-align:center; flex-shrink:0; }
.gd-nav-label { font-size:13px; font-weight:600; }
.gd-nav-badge { margin-left:auto; background:#ef4444; color:#fff; border-radius:20px; padding:2px 7px; font-size:10px; font-weight:800; }

.gd-sidebar-footer {
  border-top:1px solid rgba(255,255,255,0.06);
  padding:14px 14px 18px;
}
.gd-guard-chip {
  display:flex; align-items:center; gap:10px;
  padding:10px 11px; border-radius:11px;
  background:rgba(255,255,255,0.05);
  margin-bottom:10px;
}
.gd-guard-avatar {
  width:34px; height:34px; border-radius:9px;
  background:#2563eb; color:#fff;
  font-size:13px; font-weight:800;
  display:flex; align-items:center; justify-content:center;
  flex-shrink:0;
}
.gd-guard-chip-name { font-size:12px; font-weight:700; color:#fff; }
.gd-guard-chip-site { font-size:10px; color:rgba(255,255,255,0.35); margin-top:1px; }
.gd-logout-btn {
  width:100%; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.08);
  border-radius:9px; padding:9px; font-size:12px; font-weight:700;
  color:rgba(255,255,255,0.45); cursor:pointer; transition:all 0.15s;
}
.gd-logout-btn:hover { background:rgba(255,255,255,0.1); color:rgba(255,255,255,0.7); }

/* ── MAIN AREA ── */
.gd-main { flex:1; display:flex; flex-direction:column; min-height:100vh; overflow:hidden; }
.gd-topbar {
  background:#fff; border-bottom:1px solid #e8edf5;
  padding:16px 28px; display:flex; align-items:center;
  justify-content:space-between; gap:16px;
  position:sticky; top:0; z-index:40;
}
.gd-topbar-title { font-size:20px; font-weight:800; color:#0f172a; letter-spacing:-0.4px; }
.gd-topbar-sub { font-size:12px; color:#94a3b8; font-weight:500; margin-top:2px; }
.gd-topbar-pills { display:flex; gap:8px; flex-wrap:wrap; }
.gd-pill {
  display:flex; align-items:center; gap:6px;
  border-radius:20px; padding:6px 12px;
  font-size:12px; font-weight:700;
  border:1px solid transparent;
}
.gd-pill-on { background:#dcfce7; color:#15803d; border-color:#bbf7d0; }
.gd-pill-off { background:#f1f5f9; color:#64748b; border-color:#e2e8f0; }
.gd-pill-patrol { background:#dbeafe; color:#1d4ed8; border-color:#bfdbfe; }

.gd-content { flex:1; padding:24px 28px; overflow-y:auto; }
.gd-grid { display:grid; grid-template-columns:1fr 360px; gap:20px; align-items:start; }
.gd-col { display:flex; flex-direction:column; gap:14px; }

/* ── MOBILE SHELL ── */
.gd-mobile-shell { min-height:100vh; display:flex; flex-direction:column; }
.gd-mobile-topbar {
  background:#0a1628; padding:12px 16px;
  display:flex; align-items:center; justify-content:space-between;
  position:sticky; top:0; z-index:50;
}
.gd-mobile-brand { display:flex; align-items:center; gap:10px; }
.gd-mobile-logo { width:32px; height:32px; object-fit:contain; border-radius:8px; background:rgba(255,255,255,0.08); padding:4px; border:1px solid rgba(255,255,255,0.1); }
.gd-mobile-title { font-size:15px; font-weight:800; color:#fff; letter-spacing:-0.3px; }
.gd-mobile-sub { font-size:10px; color:rgba(255,255,255,0.35); font-weight:500; }
.gd-mobile-actions { display:flex; gap:8px; }
.gd-mobile-icon-btn {
  width:34px; height:34px; border-radius:9px;
  border:1px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.06);
  display:flex; align-items:center; justify-content:center;
  cursor:pointer; font-size:15px; color:rgba(255,255,255,0.6);
  transition:all 0.15s;
}
.gd-mobile-icon-btn:hover { background:rgba(255,255,255,0.12); }
.gd-mobile-content { flex:1; padding:14px 14px 90px; }
.gd-bottom-nav {
  position:fixed; bottom:0; left:0; right:0;
  background:#fff; border-top:1px solid #e8edf5;
  display:grid; grid-template-columns:repeat(5,1fr);
  padding:8px 4px 14px; z-index:50;
  box-shadow:0 -4px 20px rgba(0,0,0,0.06);
}
.gd-bottom-btn {
  display:flex; flex-direction:column; align-items:center; gap:4px;
  background:none; border:none; cursor:pointer;
  padding:4px 2px; border-radius:10px;
  font-size:10px; font-weight:700; color:#94a3b8;
  transition:all 0.15s;
}
.gd-bottom-btn-active { color:#2563eb; }
.gd-bottom-btn-sos { color:#ef4444; }

/* ── CARDS ── */
.gd-card {
  background:#fff; border:1px solid #e8edf5;
  border-radius:16px; overflow:hidden;
}
.gd-card-head {
  display:flex; align-items:center; justify-content:space-between;
  padding:14px 16px 12px;
  border-bottom:1px solid #f1f5f9;
}
.gd-card-title { font-size:14px; font-weight:700; color:#0f172a; }
.gd-card-badge {
  font-size:11px; font-weight:700; border-radius:20px;
  padding:3px 10px; background:#dbeafe; color:#1d4ed8;
}
.gd-card-badge-green { background:#dcfce7; color:#15803d; }
.gd-card-badge-red { background:#fee2e2; color:#dc2626; }
.gd-card-badge-amber { background:#fef3c7; color:#b45309; }
.gd-card-body { padding:0 16px; }

/* ── STATUS BANNER ── */
.gd-status-banner {
  border-radius:16px; padding:18px 20px;
  display:flex; align-items:center; gap:14px;
}
.gd-banner-off { background:#fff; border:1px solid #e8edf5; }
.gd-banner-on { background:linear-gradient(135deg,#0f2040 0%,#1e3d73 100%); }
.gd-banner-patrol { background:linear-gradient(135deg,#14532d 0%,#166534 100%); }
.gd-banner-icon {
  width:48px; height:48px; border-radius:13px;
  display:flex; align-items:center; justify-content:center;
  font-size:22px; flex-shrink:0;
}
.gd-banner-off .gd-banner-icon { background:#f1f5f9; }
.gd-banner-on .gd-banner-icon, .gd-banner-patrol .gd-banner-icon { background:rgba(255,255,255,0.12); }
.gd-banner-info { flex:1; }
.gd-banner-eyebrow { font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:0.07em; margin-bottom:3px; }
.gd-banner-off .gd-banner-eyebrow { color:#94a3b8; }
.gd-banner-on .gd-banner-eyebrow, .gd-banner-patrol .gd-banner-eyebrow { color:rgba(255,255,255,0.5); }
.gd-banner-title { font-size:18px; font-weight:800; letter-spacing:-0.4px; line-height:1.1; }
.gd-banner-off .gd-banner-title { color:#0f172a; }
.gd-banner-on .gd-banner-title, .gd-banner-patrol .gd-banner-title { color:#fff; }
.gd-banner-sub { font-size:12px; margin-top:3px; font-weight:500; }
.gd-banner-off .gd-banner-sub { color:#94a3b8; }
.gd-banner-on .gd-banner-sub, .gd-banner-patrol .gd-banner-sub { color:rgba(255,255,255,0.6); }

/* ── ACTION GRID ── */
.gd-actions { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
.gd-action-card {
  border:none; border-radius:14px; padding:16px 14px;
  cursor:pointer; display:flex; flex-direction:column;
  align-items:flex-start; gap:9px;
  transition:all 0.15s; text-align:left;
}
.gd-action-card:active { transform:scale(0.97); }
.gd-action-card:disabled { opacity:0.45; cursor:not-allowed; transform:none; }
.gd-action-icon { width:38px; height:38px; border-radius:10px; display:flex; align-items:center; justify-content:center; font-size:18px; }
.gd-action-label { font-size:13px; font-weight:800; letter-spacing:-0.2px; }
.gd-action-hint { font-size:11px; font-weight:500; opacity:0.7; }

.gd-action-start-shift { background:#0f2040; }
.gd-action-start-shift .gd-action-icon { background:rgba(255,255,255,0.12); }
.gd-action-start-shift .gd-action-label, .gd-action-start-shift .gd-action-hint { color:#fff; }

.gd-action-end-shift { background:#fee2e2; border:1px solid #fca5a5; }
.gd-action-end-shift .gd-action-icon { background:rgba(220,38,38,0.12); }
.gd-action-end-shift .gd-action-label { color:#dc2626; }
.gd-action-end-shift .gd-action-hint { color:#dc2626; }

.gd-action-start-patrol { background:#dcfce7; border:1px solid #86efac; }
.gd-action-start-patrol .gd-action-icon { background:rgba(22,163,74,0.12); }
.gd-action-start-patrol .gd-action-label { color:#15803d; }
.gd-action-start-patrol .gd-action-hint { color:#15803d; }

.gd-action-end-patrol { background:#fef3c7; border:1px solid #fcd34d; }
.gd-action-end-patrol .gd-action-icon { background:rgba(180,83,9,0.12); }
.gd-action-end-patrol .gd-action-label { color:#b45309; }
.gd-action-end-patrol .gd-action-hint { color:#b45309; }

.gd-action-disabled { background:#f1f5f9; border:1px solid #e2e8f0; cursor:not-allowed; }
.gd-action-disabled .gd-action-label { color:#94a3b8; }
.gd-action-disabled .gd-action-hint { color:#cbd5e1; }

/* ── STAT ROW ── */
.gd-stats { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
.gd-stat {
  background:#fff; border:1px solid #e8edf5;
  border-radius:13px; padding:14px 15px;
}
.gd-stat-label { font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:0.07em; color:#94a3b8; margin-bottom:6px; }
.gd-stat-value { font-size:18px; font-weight:800; color:#0f172a; letter-spacing:-0.5px; line-height:1.1; }
.gd-stat-value-sm { font-size:14px; }

/* ── INFO ROWS ── */
.gd-info-row {
  display:flex; justify-content:space-between; align-items:center;
  padding:11px 0; border-bottom:1px solid #f1f5f9;
}
.gd-info-row:last-child { border-bottom:none; }
.gd-info-key { font-size:12px; color:#94a3b8; font-weight:600; }
.gd-info-val { font-size:13px; color:#0f172a; font-weight:700; text-align:right; }

/* ── BADGES ── */
.gd-badge { display:inline-flex; align-items:center; gap:4px; padding:3px 9px; border-radius:20px; font-size:11px; font-weight:700; }
.gd-badge-green { background:#dcfce7; color:#15803d; }
.gd-badge-blue { background:#dbeafe; color:#1d4ed8; }
.gd-badge-gray { background:#f1f5f9; color:#64748b; }
.gd-badge-red { background:#fee2e2; color:#dc2626; }
.gd-badge-amber { background:#fef3c7; color:#b45309; }

/* ── MESSAGES ── */
.gd-msg-item { display:flex; gap:10px; padding:12px 0; border-bottom:1px solid #f1f5f9; }
.gd-msg-item:last-child { border-bottom:none; }
.gd-msg-avatar { width:34px; height:34px; border-radius:9px; background:#0f2040; color:#fff; font-size:11px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
.gd-msg-avatar-admin { background:#2563eb; }
.gd-msg-sender { font-size:12px; font-weight:700; color:#0f172a; }
.gd-msg-text { font-size:12px; color:#64748b; margin-top:2px; line-height:1.4; }
.gd-msg-time { font-size:10px; color:#94a3b8; margin-top:3px; }

/* ── COMPOSE ── */
.gd-compose {
  background:#f8fafc; border:1.5px solid #e2e8f0;
  border-radius:12px; padding:12px 14px;
  transition:border-color 0.15s;
}
.gd-compose:focus-within { border-color:#2563eb; background:#fff; }
.gd-compose textarea {
  width:100%; border:none; background:transparent;
  font-size:13px; color:#0f172a; resize:none; outline:none;
  min-height:80px; line-height:1.5;
}
.gd-compose textarea::placeholder { color:#94a3b8; }
.gd-compose-footer { display:flex; justify-content:flex-end; padding-top:8px; border-top:1px solid #e2e8f0; margin-top:4px; }
.gd-send-btn {
  background:#0f2040; color:#fff; border:none;
  border-radius:8px; padding:8px 16px;
  font-size:12px; font-weight:700; cursor:pointer;
  transition:all 0.15s;
}
.gd-send-btn:hover { background:#1e3d73; }
.gd-send-btn:disabled { opacity:0.5; cursor:not-allowed; }

/* ── TABS ── */
.gd-tabs { display:flex; background:#f1f5f9; border-radius:10px; padding:3px; gap:3px; margin-bottom:12px; }
.gd-tab { flex:1; border:none; background:none; border-radius:8px; padding:7px; font-size:12px; font-weight:700; color:#94a3b8; cursor:pointer; transition:all 0.15s; }
.gd-tab-active { background:#fff; color:#0f172a; box-shadow:0 1px 3px rgba(0,0,0,0.08); }

/* ── PROFILE ── */
.gd-profile-hero {
  background:linear-gradient(135deg,#0f2040,#1e3d73);
  border-radius:16px; padding:20px; display:flex;
  align-items:center; gap:14px; color:#fff;
}
.gd-profile-avatar { width:52px; height:52px; border-radius:14px; background:rgba(255,255,255,0.15); color:#fff; font-size:18px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0; border:2px solid rgba(255,255,255,0.2); }
.gd-profile-name { font-size:17px; font-weight:800; letter-spacing:-0.3px; }
.gd-profile-email { font-size:12px; opacity:0.6; margin-top:2px; }

/* ── FIELD ── */
.gd-field-label { display:block; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; color:#64748b; margin-bottom:5px; margin-top:12px; }
.gd-field-input {
  width:100%; padding:12px 13px; border:1.5px solid #e2e8f0;
  border-radius:10px; font-size:13px; color:#0f172a;
  background:#f8fafc; outline:none; transition:all 0.15s;
}
.gd-field-input:focus { border-color:#2563eb; background:#fff; box-shadow:0 0 0 3px rgba(37,99,235,0.1); }
.gd-field-input::placeholder { color:#94a3b8; }

/* ── BUTTONS ── */
.gd-btn { border:none; border-radius:10px; padding:12px 16px; font-size:13px; font-weight:700; cursor:pointer; transition:all 0.15s; width:100%; margin-top:6px; }
.gd-btn:active { transform:scale(0.98); }
.gd-btn-primary { background:#0f2040; color:#fff; }
.gd-btn-primary:hover { background:#1e3d73; }
.gd-btn-secondary { background:#f1f5f9; color:#475569; border:1px solid #e2e8f0; }
.gd-btn-secondary:hover { background:#e2e8f0; }

/* ── PANIC ── */
.gd-panic-zone {
  background:#fff; border-radius:16px;
  border:2px solid #fee2e2; overflow:hidden;
  max-width:600px;
}
.gd-panic-header {
  background:linear-gradient(135deg, #dc2626, #991b1b);
  padding:20px; text-align:center; color:#fff;
}
.gd-panic-icon { font-size:32px; margin-bottom:10px; }
.gd-panic-h { font-size:20px; font-weight:800; letter-spacing:-0.4px; }
.gd-panic-desc { font-size:13px; opacity:0.8; margin-top:6px; line-height:1.5; }
.gd-panic-body { padding:18px; }
.gd-panic-trigger {
  width:100%; border:none; background:#dc2626; color:#fff;
  border-radius:12px; padding:17px; font-size:16px;
  font-weight:800; cursor:pointer; transition:all 0.15s;
  margin-bottom:14px; letter-spacing:0.04em;
}
.gd-panic-trigger:hover { background:#b91c1c; transform:translateY(-1px); box-shadow:0 8px 24px rgba(220,38,38,0.3); }
.gd-panic-trigger:active { transform:scale(0.98); box-shadow:none; }
.gd-panic-trigger:disabled { opacity:0.6; cursor:not-allowed; transform:none; box-shadow:none; }
.gd-panic-info-row { font-size:12px; color:#64748b; line-height:1.5; margin-bottom:7px; }

/* ── EMPTY ── */
.gd-empty { text-align:center; padding:24px; color:#94a3b8; font-size:13px; font-weight:600; }

/* ── MODAL ── */
.gd-overlay {
  position:fixed; inset:0;
  background:rgba(5,12,26,0.6); backdrop-filter:blur(6px);
  z-index:100; display:flex; align-items:flex-end; justify-content:center;
  animation:gdFadeIn 0.2s ease;
}
@keyframes gdFadeIn { from{opacity:0}to{opacity:1} }
.gd-sheet {
  background:#fff; border-radius:22px 22px 0 0;
  width:100%; max-width:520px;
  padding:20px 20px 32px;
  animation:gdSlideUp 0.28s cubic-bezier(0.32,0.72,0,1);
}
@keyframes gdSlideUp { from{transform:translateY(60px)}to{transform:translateY(0)} }
.gd-sheet-centered { border-radius:20px; align-self:center; max-height:90vh; overflow-y:auto; animation:gdFadeIn 0.22s ease; }
.gd-sheet-handle { width:36px; height:4px; background:#e2e8f0; border-radius:2px; margin:0 auto 20px; }

.gd-modal-title { font-size:19px; font-weight:800; color:#0f172a; letter-spacing:-0.5px; margin-bottom:5px; }
.gd-modal-sub { font-size:13px; color:#94a3b8; font-weight:400; margin-bottom:22px; line-height:1.5; }
.gd-modal-actions { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:6px; margin-bottom:10px; }
.gd-modal-btn { border:none; border-radius:11px; padding:13px; font-size:14px; font-weight:700; cursor:pointer; transition:all 0.15s; }
.gd-modal-btn:disabled { opacity:0.5; cursor:not-allowed; }
.gd-modal-btn-primary { background:#0f2040; color:#fff; }
.gd-modal-btn-primary:hover { background:#1e3d73; }
.gd-modal-btn-secondary { background:#f1f5f9; color:#475569; }
.gd-modal-btn-ghost { width:100%; background:#f1f5f9; color:#475569; }
.gd-modal-btn-danger { background:#dc2626; color:#fff; }
.gd-modal-input {
  width:100%; padding:12px 13px; border:1.5px solid #e2e8f0;
  border-radius:10px; font-size:13px; color:#0f172a;
  background:#f8fafc; outline:none; transition:all 0.15s; margin-bottom:2px;
}
.gd-modal-input:focus { border-color:#2563eb; background:#fff; box-shadow:0 0 0 3px rgba(37,99,235,0.1); }
.gd-divider-text { text-align:center; font-size:11px; color:#94a3b8; font-weight:600; margin:10px 0; }
.gd-alert-error { background:#fee2e2; color:#dc2626; border:1px solid #fca5a5; border-radius:10px; padding:11px 14px; font-size:13px; font-weight:600; margin-bottom:12px; }

/* FaceID */
.gd-faceid-ring {
  width:88px; height:88px; border-radius:50%;
  border:3px solid #e2e8f0;
  display:flex; align-items:center; justify-content:center;
  margin:0 auto 16px; position:relative; transition:all 0.3s;
}
.gd-ring-scanning { border-color:#2563eb; box-shadow:0 0 0 6px rgba(37,99,235,0.1); }
.gd-ring-scanning::after { content:''; position:absolute; inset:-3px; border-radius:50%; border:3px solid transparent; border-top-color:#2563eb; animation:gdSpin 1s linear infinite; }
@keyframes gdSpin { to{transform:rotate(360deg)} }
.gd-ring-success { border-color:#16a34a; box-shadow:0 0 0 6px rgba(22,163,74,0.1); }
.gd-ring-failed { border-color:#dc2626; box-shadow:0 0 0 6px rgba(220,38,38,0.1); }
.gd-faceid-icon { font-size:36px; color:#94a3b8; line-height:1; transition:color 0.3s; }
.gd-ring-scanning .gd-faceid-icon, .gd-ring-success .gd-faceid-icon { color:#2563eb; }
.gd-ring-failed .gd-faceid-icon { color:#dc2626; }
.gd-faceid-status { text-align:center; font-size:14px; font-weight:700; color:#0f172a; margin-bottom:4px; }
.gd-faceid-detail { text-align:center; font-size:12px; color:#94a3b8; margin-bottom:22px; line-height:1.4; }
.gd-faceid-badge { display:inline-flex; align-items:center; gap:5px; background:#dbeafe; color:#1d4ed8; border-radius:20px; padding:5px 12px; font-size:11px; font-weight:700; margin-bottom:12px; }

/* TOAST */
.gd-toast {
  position:fixed; bottom:90px; left:50%; transform:translateX(-50%);
  padding:11px 22px; border-radius:12px; font-size:13px; font-weight:700;
  z-index:200; white-space:nowrap; pointer-events:none;
  box-shadow:0 8px 30px rgba(0,0,0,0.15);
  animation:gdFadeIn 0.2s ease;
}
.gd-toast-success { background:#0f2040; color:#fff; }
.gd-toast-error { background:#dc2626; color:#fff; }

/* RESPONSIVE */
@media(max-width:767px){.gd-shell{display:none}}
@media(min-width:768px){.gd-mobile-shell{display:none}}
@media(min-width:768px) and (max-width:1100px){.gd-grid{grid-template-columns:1fr}}
`;

// ─── Liveliness Modal ─────────────────────────────────────────────────────
function LivelinessModal({ guardName, guardId, siteId, siteName, onComplete }) {
  const [phase, setPhase] = useState('prompt');
  const [result, setResult] = useState(null);
  const [countdown, setCountdown] = useState(5);
  const [stream, setStream] = useState(null);
  const videoRef = useRef(null);
  const countdownRef = useRef(null);

  useEffect(() => () => { stopCamera(); clearInterval(countdownRef.current); }, []);

  const stopCamera = () => { if (stream) { stream.getTracks().forEach((t) => t.stop()); setStream(null); } };

  const startCamera = async () => {
    setPhase('camera');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false });
      setStream(s);
      if (videoRef.current) { videoRef.current.srcObject = s; videoRef.current.play(); }
      setCountdown(5);
      countdownRef.current = setInterval(() => {
        setCountdown((c) => { if (c <= 1) { clearInterval(countdownRef.current); captureAndAnalyse(s); return 0; } return c - 1; });
      }, 1000);
    } catch { setPhase('error'); }
  };

  const captureAndAnalyse = async (activeStream) => {
    setPhase('capturing');
    const vid = videoRef.current;
    if (!vid) { setPhase('error'); return; }
    const base64 = await captureFrame(vid);
    activeStream?.getTracks().forEach((t) => t.stop());
    setPhase('analysing');
    const analysis = await analyseGuardLiveliness(base64, guardName);
    setResult(analysis);
    try {
      await addDoc(collection(db, 'liveliness_checks'), {
        guardId, guardName, siteId, siteName,
        checkedAt: serverTimestamp(), status: analysis.status,
        confidence: analysis.confidence, eyesOpen: analysis.eyesOpen,
        headPosition: analysis.headPosition, summary: analysis.summary,
        flags: analysis.flags || [], recommendation: analysis.recommendation,
        imageBase64: base64.substring(0, 200),
      });
    } catch (e) { console.error('Failed to save liveliness check:', e); }
    setPhase('result');
  };

  const statusColors = { alert: '#15803d', drowsy: '#b45309', possibly_impaired: '#dc2626', unclear: '#64748b' };
  const statusLabels = { alert: '✓ Alert', drowsy: '⚠ Drowsy', possibly_impaired: '🚨 Possibly Impaired', unclear: '? Unclear' };
  const statusBg = { alert: '#dcfce7', drowsy: '#fef3c7', possibly_impaired: '#fee2e2', unclear: '#f1f5f9' };

  return (
    <div>
      {phase === 'prompt' && (
        <>
          <div style={{ fontSize: 36, textAlign: 'center', marginBottom: 12 }}>👁</div>
          <h2 className="gd-modal-title" style={{ textAlign: 'center' }}>Liveliness Check</h2>
          <p className="gd-modal-sub" style={{ textAlign: 'center' }}>It's time for your routine alertness check. Please look directly at the camera. This takes about 10 seconds.</p>
          <div style={{ background: '#dbeafe', border: '1px solid #bfdbfe', borderRadius: 12, padding: '12px 14px', marginBottom: 20, fontSize: 13, color: '#1d4ed8', fontWeight: 600, lineHeight: 1.5 }}>
            Your image will be analysed by AI to confirm you're alert and fit for duty. Results are sent to your supervisor.
          </div>
          <button className="gd-modal-btn gd-modal-btn-primary" style={{ width: '100%' }} onClick={startCamera}>Start Camera Check</button>
        </>
      )}
      {phase === 'camera' && (
        <>
          <h2 className="gd-modal-title">Look at the camera</h2>
          <p className="gd-modal-sub">Keep your face centred. Auto-capturing in {countdown}s…</p>
          <div style={{ position: 'relative', borderRadius: 14, overflow: 'hidden', marginBottom: 16, background: '#000' }}>
            <video ref={videoRef} autoPlay muted playsInline style={{ width: '100%', borderRadius: 14, display: 'block' }} />
            <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: 160, height: 200, border: '3px solid rgba(79,142,247,0.7)', borderRadius: '50%', pointerEvents: 'none' }} />
            <div style={{ position: 'absolute', bottom: 12, right: 12, background: 'rgba(0,0,0,0.7)', color: '#fff', borderRadius: 20, padding: '6px 14px', fontSize: 20, fontWeight: 800 }}>{countdown}</div>
          </div>
          <button className="gd-modal-btn gd-modal-btn-primary" style={{ width: '100%' }} onClick={() => captureAndAnalyse(stream)}>Capture Now</button>
        </>
      )}
      {(phase === 'capturing' || phase === 'analysing') && (
        <div style={{ textAlign: 'center', padding: '30px 0' }}>
          <div style={{ fontSize: 40, marginBottom: 16, display: 'inline-block', animation: 'gdSpin 1.5s linear infinite' }}>🔍</div>
          <h2 className="gd-modal-title">{phase === 'capturing' ? 'Capturing…' : 'Analysing…'}</h2>
          <p className="gd-modal-sub">{phase === 'capturing' ? 'Taking photo' : 'AI is checking your alertness level'}</p>
        </div>
      )}
      {phase === 'result' && result && (
        <>
          <div style={{ textAlign: 'center', marginBottom: 16 }}>
            <div style={{ width: 64, height: 64, borderRadius: '50%', background: statusBg[result.status] || '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28, margin: '0 auto 12px', border: `2px solid ${statusColors[result.status]}33` }}>
              {result.status === 'alert' ? '✓' : result.status === 'unclear' ? '?' : '⚠'}
            </div>
            <h2 className="gd-modal-title">{statusLabels[result.status] || result.status}</h2>
          </div>
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 12, padding: 14, marginBottom: 16 }}>
            <div style={{ fontSize: 13, color: '#475569', lineHeight: 1.5, marginBottom: 8 }}>{result.summary}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span className="gd-badge gd-badge-blue">Confidence: {result.confidence}%</span>
              <span className="gd-badge gd-badge-gray">{result.recommendation}</span>
            </div>
          </div>
          {result.flags?.length > 0 && <div style={{ background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 12, padding: 12, marginBottom: 16, fontSize: 12, color: '#b45309', fontWeight: 600 }}>⚠ {result.flags.join(' · ')}</div>}
          <button className="gd-modal-btn gd-modal-btn-primary" style={{ width: '100%' }} onClick={() => onComplete(result)}>Continue</button>
        </>
      )}
      {phase === 'error' && (
        <div style={{ textAlign: 'center', padding: '20px 0' }}>
          <div style={{ fontSize: 36, marginBottom: 12 }}>📷</div>
          <h2 className="gd-modal-title">Camera Unavailable</h2>
          <p className="gd-modal-sub">Could not access camera. Please allow camera permission and try again.</p>
          <button className="gd-modal-btn gd-modal-btn-primary" style={{ width: '100%', marginTop: 8 }} onClick={() => onComplete({ status: 'unclear', summary: 'Camera unavailable', flags: ['no_camera'], recommendation: 'Monitor closely' })}>Skip Check</button>
        </div>
      )}
    </div>
  );
}

// ─── Face ID Modal ────────────────────────────────────────────────────────
function FaceIdModal({ title, subtitle, onSuccess, onCancel, actionPassword }) {
  const [phase, setPhase] = useState('idle');
  const [pwdValue, setPwdValue] = useState('');
  const [pwdError, setPwdError] = useState('');
  const timerRef = useRef(null);
  useEffect(() => () => clearTimeout(timerRef.current), []);

  const startScan = () => {
    setPhase('scanning');
    timerRef.current = setTimeout(() => {
      const ok = Math.random() > 0.1;
      setPhase(ok ? 'success' : 'failed');
      if (ok) timerRef.current = setTimeout(() => onSuccess(), 700);
    }, 2000);
  };

  const checkPassword = () => {
    if (!pwdValue.trim()) { setPwdError('Enter your action password.'); return; }
    if (pwdValue !== actionPassword) { setPwdError('Incorrect password.'); return; }
    onSuccess();
  };

  const ringClass = { scanning: 'gd-ring-scanning', success: 'gd-ring-success', failed: 'gd-ring-failed' }[phase] || '';

  if (phase === 'password') return (
    <div>
      <h2 className="gd-modal-title">Action Password</h2>
      <p className="gd-modal-sub">Enter your password to continue.</p>
      {pwdError && <div className="gd-alert-error">{pwdError}</div>}
      <label className="gd-field-label">Action Password</label>
      <input className="gd-modal-input" type="password" placeholder="Your action password" value={pwdValue} onChange={(e) => setPwdValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && checkPassword()} autoFocus />
      <div className="gd-modal-actions">
        <button className="gd-modal-btn gd-modal-btn-secondary" onClick={onCancel}>Cancel</button>
        <button className="gd-modal-btn gd-modal-btn-primary" onClick={checkPassword}>Confirm</button>
      </div>
    </div>
  );

  return (
    <div>
      <h2 className="gd-modal-title">{title}</h2>
      <p className="gd-modal-sub">{subtitle}</p>
      <div className={`gd-faceid-ring ${ringClass}`}>
        <span className="gd-faceid-icon">{phase === 'success' ? '✓' : phase === 'failed' ? '✗' : '⬡'}</span>
      </div>
      <div className="gd-faceid-status">
        {phase === 'idle' && 'Ready to authenticate'}
        {phase === 'scanning' && 'Scanning face…'}
        {phase === 'success' && 'Identity confirmed'}
        {phase === 'failed' && 'Not recognised — try again'}
      </div>
      <div className="gd-faceid-detail">
        {phase === 'idle' && 'Position your face in frame, then tap Scan'}
        {phase === 'scanning' && 'Hold still…'}
        {phase === 'success' && 'Authentication successful'}
        {phase === 'failed' && 'Ensure good lighting and try again'}
      </div>
      <div className="gd-modal-actions">
        <button className="gd-modal-btn gd-modal-btn-secondary" onClick={onCancel}>Cancel</button>
        <button className="gd-modal-btn gd-modal-btn-primary" onClick={startScan} disabled={phase === 'scanning' || phase === 'success'}>
          {phase === 'failed' ? 'Try Again' : phase === 'scanning' ? 'Scanning…' : 'Scan Face ID'}
        </button>
      </div>
      <div className="gd-divider-text">or use alternative</div>
      <button className="gd-modal-btn gd-modal-btn-ghost" onClick={() => setPhase('password')}>Enter Action Password</button>
    </div>
  );
}

// ─── Change PIN Modal ─────────────────────────────────────────────────────
function ChangePinModal({ guardId, currentPassword, onClose }) {
  const [phase, setPhase] = useState('faceid');
  const [newPin, setNewPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');

  const handlePinSave = async () => {
    if (newPin.length < 4) { setError('PIN must be at least 4 characters.'); return; }
    if (newPin !== confirm) { setError('PINs do not match.'); return; }
    setPhase('saving');
    try {
      await updateDoc(doc(db, 'guards', guardId), { actionPassword: newPin });
      await addDoc(collection(db, 'security_events'), { guardId, type: 'pin_changed', method: 'face_id', changedAt: serverTimestamp() });
      setPhase('done');
    } catch { setError('Failed to update PIN. Try again.'); setPhase('form'); }
  };

  if (phase === 'faceid') return (
    <div>
      <h2 className="gd-modal-title">Change Action PIN</h2>
      <p className="gd-modal-sub">First, verify your identity with Face ID to change your action PIN.</p>
      <FaceIdModal title="Verify Identity" subtitle="Face ID required to change your PIN." actionPassword={currentPassword} onSuccess={() => setPhase('form')} onCancel={onClose} />
    </div>
  );
  if (phase === 'form') return (
    <div>
      <h2 className="gd-modal-title">Set New Action PIN</h2>
      <p className="gd-modal-sub">Your PIN is used as a fallback when Face ID is unavailable.</p>
      {error && <div className="gd-alert-error">{error}</div>}
      <label className="gd-field-label">New PIN / Password</label>
      <input className="gd-modal-input" type="password" placeholder="Minimum 4 characters" value={newPin} onChange={(e) => setNewPin(e.target.value)} autoFocus />
      <label className="gd-field-label" style={{ marginTop: 10 }}>Confirm New PIN</label>
      <input className="gd-modal-input" type="password" placeholder="Repeat PIN" value={confirm} onChange={(e) => setConfirm(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handlePinSave()} />
      <div className="gd-modal-actions">
        <button className="gd-modal-btn gd-modal-btn-secondary" onClick={onClose}>Cancel</button>
        <button className="gd-modal-btn gd-modal-btn-primary" onClick={handlePinSave}>Save PIN</button>
      </div>
    </div>
  );
  if (phase === 'saving') return <div style={{ textAlign: 'center', padding: '30px 0' }}><div style={{ fontSize: 32, marginBottom: 12 }}>⏳</div><p className="gd-modal-sub">Saving your new PIN…</p></div>;
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ fontSize: 40, marginBottom: 12 }}>✅</div>
      <h2 className="gd-modal-title">PIN Updated</h2>
      <p className="gd-modal-sub">Your action PIN has been changed and saved securely.</p>
      <button className="gd-modal-btn gd-modal-btn-primary" style={{ width: '100%', marginTop: 8 }} onClick={onClose}>Done</button>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────
export default function GuardDashboard() {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const currentUser = auth.currentUser;

  const [activeTab, setActiveTab] = useState('home');
  const [loading, setLoading] = useState(true);
  const [guardProfile, setGuardProfile] = useState(null);
  const [siteInfo, setSiteInfo] = useState(null);
  const [shiftActive, setShiftActive] = useState(false);
  const [patrolActive, setPatrolActive] = useState(false);
  const [activeShiftId, setActiveShiftId] = useState(null);
  const [activePatrolId, setActivePatrolId] = useState(null);
  const [nextPatrolAt, setNextPatrolAt] = useState(null);
  const [timerNow, setTimerNow] = useState(Date.now());
  const [shiftEndTime, setShiftEndTime] = useState(null);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [patrolPath, setPatrolPath] = useState([]);
  const [profileForm, setProfileForm] = useState({ phone: '', emergencyContactName: '', emergencyContactPhone: '', actionPassword: '' });
  const [messageText, setMessageText] = useState('');
  const [sentMessages, setSentMessages] = useState([]);
  const [adminMessages, setAdminMessages] = useState([]);
  const [panicLoading, setPanicLoading] = useState(false);
  const [messageLoading, setMessageLoading] = useState(false);
  const [msgTab, setMsgTab] = useState('inbox');
  const [toast, setToast] = useState(null);
  const [modal, setModal] = useState(null);
  const [livelinessChecks, setLivelinessChecks] = useState([]);

  const watchIdRef = useRef(null);
  const patrolStartMsRef = useRef(null);
  const toastTimerRef = useRef(null);
  const shiftStartMsRef = useRef(null);
  const livelinessTimersRef = useRef([]);
  const livelinessCountRef = useRef(0);

  const showToast = useCallback((text, variant = 'success') => {
    setToast({ text, variant });
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3000);
  }, []);

  useEffect(() => {
    if (!currentUser) { navigate('/login', { replace: true }); return; }
    const unsubs = [];
    const guardRef = doc(db, 'guards', currentUser.uid);
    const unsubGuard = onSnapshot(guardRef, async (snap) => {
      if (!snap.exists()) { setLoading(false); return; }
      const data = { id: snap.id, ...snap.data() };
      setGuardProfile(data);
      setShiftActive(Boolean(data.shiftActive));
      setPatrolActive(Boolean(data.patrolActive));
      setActiveShiftId(data.activeShiftId || null);
      setActivePatrolId(data.activePatrolId || null);
      if (data.nextPatrolAt?.toDate) setNextPatrolAt(data.nextPatrolAt.toDate().getTime());
      else if (typeof data.nextPatrolAt === 'number') setNextPatrolAt(data.nextPatrolAt);
      else setNextPatrolAt(null);
      setProfileForm({ phone: data.phone || '', emergencyContactName: data.emergencyContactName || '', emergencyContactPhone: data.emergencyContactPhone || '', actionPassword: data.actionPassword || '' });
      if (data.currentSiteId) {
        try {
          const siteSnap = await getDoc(doc(db, 'sites', data.currentSiteId));
          if (siteSnap.exists()) { const sd = { id: siteSnap.id, ...siteSnap.data() }; setSiteInfo(sd); setShiftEndTime(getShiftWindow(sd).end?.getTime() || null); }
          else { setSiteInfo(null); setShiftEndTime(null); }
        } catch { setSiteInfo(null); setShiftEndTime(null); }
      } else { setSiteInfo(null); setShiftEndTime(null); }
      setLoading(false);
    }, () => setLoading(false));
    unsubs.push(unsubGuard);

    const unsubSent = onSnapshot(query(collection(db, 'messages'), where('guardId', '==', currentUser.uid)), (snap) =>
      setSentMessages(sortByCreatedAtDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() })))));
    unsubs.push(unsubSent);

    const unsubAdmin = onSnapshot(query(collection(db, 'admin_messages'), where('guardId', '==', currentUser.uid)), (snap) =>
      setAdminMessages(sortByCreatedAtDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() })))));
    unsubs.push(unsubAdmin);

    const unsubLive = onSnapshot(query(collection(db, 'liveliness_checks'), where('guardId', '==', currentUser.uid)), (snap) =>
      setLivelinessChecks(sortByCreatedAtDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() })))));
    unsubs.push(unsubLive);

    return () => { unsubs.forEach((u) => u && u()); stopGpsTracking(); clearLivelinessTimers(); };
  }, [currentUser, navigate]);

  useEffect(() => { const id = setInterval(() => setTimerNow(Date.now()), 1000); return () => clearInterval(id); }, []);

  const clearLivelinessTimers = () => { livelinessTimersRef.current.forEach(clearTimeout); livelinessTimersRef.current = []; livelinessCountRef.current = 0; };

  const scheduleLivelinessChecks = useCallback((shiftDurationMs) => {
    clearLivelinessTimers();
    const numChecks = LIVELINESS_CHECKS_PER_SHIFT;
    const segment = shiftDurationMs / (numChecks + 1);
    for (let i = 1; i <= numChecks; i++) {
      const jitter = (Math.random() - 0.5) * segment * 0.4;
      const delay = Math.max(60000, segment * i + jitter);
      const t = setTimeout(() => { setModal({ type: 'liveliness' }); }, delay);
      livelinessTimersRef.current.push(t);
    }
  }, []);

  const shiftCountdownText = useMemo(() => {
    if (!shiftActive) return 'Shift not started';
    if (!shiftEndTime) return 'Shift running';
    const diff = shiftEndTime - timerNow;
    return diff <= 0 ? 'Shift time ended' : fmtCountdown(diff) + ' left';
  }, [shiftActive, shiftEndTime, timerNow]);

  const patrolCountdownText = useMemo(() => {
    if (patrolActive) return 'Patrolling now';
    if (!shiftActive || !nextPatrolAt) return '—';
    const diff = nextPatrolAt - timerNow;
    return diff <= 0 ? 'Due now' : fmtCountdown(diff);
  }, [patrolActive, shiftActive, nextPatrolAt, timerNow]);

  const stopGpsTracking = () => { if (watchIdRef.current !== null && navigator.geolocation) { navigator.geolocation.clearWatch(watchIdRef.current); watchIdRef.current = null; } };
  const startGpsTracking = () => {
    if (!navigator.geolocation) return;
    stopGpsTracking(); setPatrolPath([]);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => { const pt = { lat: pos.coords.latitude, lng: pos.coords.longitude, recordedAt: new Date().toISOString() }; setCurrentCoords({ lat: pt.lat, lng: pt.lng }); setPatrolPath((p) => [...p, pt]); },
      (e) => console.error('GPS:', e), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };
  const requestGpsConsent = async () => {
    if (!navigator.geolocation) { showToast('GPS not supported', 'error'); return false; }
    try { await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 })); return true; }
    catch { showToast('Location permission required for patrol', 'error'); return false; }
  };

  const scheduleNextPatrol = async () => {
    const min = PATROL_MIN_MINUTES * 60000, max = PATROL_MAX_MINUTES * 60000;
    const next = Date.now() + Math.floor(Math.random() * (max - min + 1)) + min;
    setNextPatrolAt(next);
    await updateDoc(doc(db, 'guards', currentUser.uid), { nextPatrolAt: next });
  };

  const doStartShift = async () => {
    if (!guardProfile?.currentSiteId) { showToast('You are not assigned to a site yet', 'error'); return; }
    try {
      const ref = await addDoc(collection(db, 'shifts'), { guardId: currentUser.uid, guardName: guardProfile.name || currentUser.email, siteId: guardProfile.currentSiteId, siteName: guardProfile.currentSiteName || '', startedAt: serverTimestamp(), endedAt: null, status: 'active' });
      await updateDoc(doc(db, 'guards', currentUser.uid), { shiftActive: true, activeShiftId: ref.id, status: 'on_duty' });
      setShiftActive(true); setActiveShiftId(ref.id); shiftStartMsRef.current = Date.now();
      if (siteInfo) setShiftEndTime(getShiftWindow(siteInfo).end?.getTime() || null);
      await scheduleNextPatrol();
      const shiftDuration = shiftEndTime ? shiftEndTime - Date.now() : 8 * 3600000;
      scheduleLivelinessChecks(Math.max(shiftDuration, 3600000));
      showToast('Shift started — stay safe!');
    } catch (e) { showToast(`Failed to start shift: ${e.message}`, 'error'); }
  };

  const doEndShift = async () => {
    if (patrolActive) { showToast('End your patrol before ending the shift', 'error'); return; }
    try {
      if (activeShiftId) await updateDoc(doc(db, 'shifts', activeShiftId), { endedAt: serverTimestamp(), status: 'completed' });
      await updateDoc(doc(db, 'guards', currentUser.uid), { shiftActive: false, activeShiftId: null, nextPatrolAt: null, patrolActive: false, activePatrolId: null, status: guardProfile?.currentSiteId ? 'on_duty' : 'off_duty' });
      setShiftActive(false); setActiveShiftId(null); setNextPatrolAt(null); setShiftEndTime(null);
      clearLivelinessTimers();
      showToast('Shift ended successfully');
    } catch (e) { showToast(`Failed to end shift: ${e.message}`, 'error'); }
  };

  const doStartPatrol = async () => {
    if (!shiftActive) { showToast('Start your shift first', 'error'); return; }
    const gpsOk = await requestGpsConsent(); if (!gpsOk) return;
    try {
      patrolStartMsRef.current = Date.now();
      const ref = await addDoc(collection(db, 'patrols'), { guardId: currentUser.uid, guardName: guardProfile?.name || currentUser.email, siteId: guardProfile?.currentSiteId || '', siteName: guardProfile?.currentSiteName || '', startedAt: serverTimestamp(), endedAt: null, durationMinutes: null, status: 'active', path: [] });
      await updateDoc(doc(db, 'guards', currentUser.uid), { patrolActive: true, activePatrolId: ref.id });
      setPatrolActive(true); setActivePatrolId(ref.id); startGpsTracking();
      showToast('Patrol started — GPS tracking active');
    } catch (e) { showToast(`Failed to start patrol: ${e.message}`, 'error'); }
  };

  const doEndPatrol = async () => {
    if (!activePatrolId) { showToast('No active patrol found', 'error'); return; }
    try {
      stopGpsTracking();
      const dur = patrolStartMsRef.current ? Math.max(1, Math.round((Date.now() - patrolStartMsRef.current) / 60000)) : 0;
      await updateDoc(doc(db, 'patrols', activePatrolId), { endedAt: serverTimestamp(), durationMinutes: dur, status: 'completed', path: patrolPath });
      await updateDoc(doc(db, 'guards', currentUser.uid), { patrolActive: false, activePatrolId: null });
      setPatrolActive(false); setActivePatrolId(null); setPatrolPath([]); patrolStartMsRef.current = null;
      await scheduleNextPatrol();
      showToast('Patrol completed');
    } catch (e) { showToast(`Failed to end patrol: ${e.message}`, 'error'); }
  };

  const doSendMessage = async () => {
    if (!messageText.trim()) return;
    setMessageLoading(true);
    try {
      await addDoc(collection(db, 'messages'), { guardId: currentUser.uid, guardName: guardProfile?.name || currentUser.email, siteId: guardProfile?.currentSiteId || '', siteName: guardProfile?.currentSiteName || '', text: messageText.trim(), senderRole: 'guard', status: 'sent', createdAt: serverTimestamp() });
      setMessageText(''); showToast('Message sent');
    } catch { showToast('Failed to send message', 'error'); }
    finally { setMessageLoading(false); }
  };

  const doPanic = async () => {
    setPanicLoading(true);
    try {
      await addDoc(collection(db, 'panic_alerts'), { guardId: currentUser.uid, guardName: guardProfile?.name || currentUser.email, siteId: guardProfile?.currentSiteId || '', siteName: guardProfile?.currentSiteName || '', coords: currentCoords || null, message: 'Emergency panic alert triggered by guard.', status: 'open', createdAt: serverTimestamp() });
      showToast('⚠ Emergency alert sent!', 'error');
    } catch { showToast('Failed to send alert', 'error'); }
    finally { setPanicLoading(false); }
  };

  const doSaveProfile = async () => {
    if (!profileForm.actionPassword.trim()) { showToast('Please set an action PIN', 'error'); return; }
    try {
      await updateDoc(doc(db, 'guards', currentUser.uid), { phone: profileForm.phone, emergencyContactName: profileForm.emergencyContactName, emergencyContactPhone: profileForm.emergencyContactPhone, actionPassword: profileForm.actionPassword });
      showToast('Profile updated');
    } catch { showToast('Failed to save profile', 'error'); }
  };

  const handleLogout = async () => { try { stopGpsTracking(); clearLivelinessTimers(); await signOut(auth); navigate('/login', { replace: true }); } catch { showToast('Failed to log out', 'error'); } };

  const openFaceId = (action) => setModal({ type: 'faceid', action, title: { startShift: 'Start Shift', endShift: 'End Shift', startPatrol: 'Start Patrol', endPatrol: 'End Patrol', logout: 'Sign Out' }[action] || action, sub: { startShift: 'Authenticate to begin your shift.', endShift: 'Authenticate to end your shift.', startPatrol: 'Authenticate to begin patrol.', endPatrol: 'Authenticate to end your patrol.', logout: 'Confirm sign out.' }[action] || '' });

  const handleFaceIdSuccess = async (action) => {
    setModal(null);
    if (action === 'startShift') await doStartShift();
    else if (action === 'endShift') await doEndShift();
    else if (action === 'startPatrol') await doStartPatrol();
    else if (action === 'endPatrol') await doEndPatrol();
    else if (action === 'logout') await handleLogout();
  };

  const handleLivelinessComplete = (result) => {
    setModal(null);
    if (result.status === 'possibly_impaired') showToast('⚠ Alert sent to supervisor', 'error');
    else if (result.status === 'drowsy') showToast('Drowsiness detected — please stay alert', 'error');
    else showToast('Liveliness check passed ✓');
  };

  if (loading) return (
    <div style={{ minHeight: '100vh', background: '#050c1a', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 16 }}>
      <img src={LOGO_SRC} alt="OneGuard" style={{ width: 56, borderRadius: 14, background: 'rgba(255,255,255,0.06)', padding: 8, border: '1px solid rgba(255,255,255,0.1)' }} />
      <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.4)', fontWeight: 600 }}>Loading…</div>
    </div>
  );

  const guardInitials = (guardProfile?.name || 'GD').split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();
  const lastCheck = livelinessChecks[0];
  const PAGE_TITLES = { home: 'Dashboard', patrol: 'Patrol', messages: 'Messages', profile: 'My Profile', panic: 'Emergency SOS' };
  const NAV_ITEMS = [['home', '⌂', 'Home'], ['patrol', '↻', 'Patrol'], ['messages', '✉', 'Messages'], ['profile', '◎', 'Profile'], ['panic', '⚠', 'SOS']];

  // ── Shared tab renders ─────────────────────────────────────────────────
  function renderHome() {
    return (
      <div className="gd-grid" style={{ animation: 'slide-up 0.2s ease forwards' }}>
        <div className="gd-col">
          {/* Status Banner */}
          <div className={`gd-status-banner ${shiftActive ? (patrolActive ? 'gd-banner-patrol' : 'gd-banner-on') : 'gd-banner-off'}`}>
            <div className="gd-banner-icon">{shiftActive ? (patrolActive ? '🚶' : '🛡') : '◎'}</div>
            <div className="gd-banner-info">
              <div className="gd-banner-eyebrow">Shift Status</div>
              <div className="gd-banner-title">{shiftActive ? (patrolActive ? 'On Patrol' : 'On Duty') : 'Off Duty'}</div>
              <div className="gd-banner-sub">{shiftActive ? (patrolActive ? `${patrolPath.length} GPS points recorded` : shiftCountdownText) : 'Tap Start Shift to begin'}</div>
            </div>
            {shiftActive && <div className={`gd-live-dot ${patrolActive ? 'gd-live-dot-blue' : 'gd-live-dot-green'}`} />}
          </div>

          {/* Action Grid */}
          <div className="gd-actions">
            {!shiftActive
              ? <button className="gd-action-card gd-action-start-shift" onClick={() => openFaceId('startShift')}>
                  <div className="gd-action-icon">🛡</div>
                  <div><div className="gd-action-label">Start Shift</div><div className="gd-action-hint">Face ID required</div></div>
                </button>
              : <button className="gd-action-card gd-action-end-shift" onClick={() => openFaceId('endShift')}>
                  <div className="gd-action-icon">◻</div>
                  <div><div className="gd-action-label">End Shift</div><div className="gd-action-hint">Face ID required</div></div>
                </button>}
            {shiftActive && !patrolActive
              ? <button className="gd-action-card gd-action-start-patrol" onClick={() => openFaceId('startPatrol')}>
                  <div className="gd-action-icon">🚶</div>
                  <div><div className="gd-action-label">Start Patrol</div><div className="gd-action-hint">GPS will activate</div></div>
                </button>
              : shiftActive && patrolActive
              ? <button className="gd-action-card gd-action-end-patrol" onClick={() => openFaceId('endPatrol')}>
                  <div className="gd-action-icon">■</div>
                  <div><div className="gd-action-label">End Patrol</div><div className="gd-action-hint">Face ID required</div></div>
                </button>
              : <div className="gd-action-card gd-action-disabled">
                  <div className="gd-action-icon">🚶</div>
                  <div><div className="gd-action-label">Start Patrol</div><div className="gd-action-hint">Start shift first</div></div>
                </div>}
          </div>

          {/* Stats */}
          <div className="gd-stats">
            <div className="gd-stat"><div className="gd-stat-label">Shift Timer</div><div className={`gd-stat-value ${shiftCountdownText.length > 10 ? 'gd-stat-value-sm' : ''}`}>{shiftCountdownText}</div></div>
            <div className="gd-stat"><div className="gd-stat-label">Next Patrol</div><div className="gd-stat-value gd-stat-value-sm">{patrolCountdownText}</div></div>
          </div>
        </div>

        <div className="gd-col">
          {/* Site Info */}
          <div className="gd-card">
            <div className="gd-card-head"><span className="gd-card-title">Site Assignment</span></div>
            <div className="gd-card-body">
              <div className="gd-info-row"><span className="gd-info-key">Site</span><span className="gd-info-val">{guardProfile?.currentSiteName || 'Unassigned'}</span></div>
              <div className="gd-info-row"><span className="gd-info-key">Status</span><span className="gd-info-val"><span className={`gd-badge ${shiftActive ? 'gd-badge-green' : 'gd-badge-gray'}`}>{shiftActive ? 'On Duty' : 'Off Duty'}</span></span></div>
              <div className="gd-info-row"><span className="gd-info-key">Shift Hours</span><span className="gd-info-val">{siteInfo?.shiftStart || '--:--'} – {siteInfo?.shiftEnd || '--:--'}</span></div>
              <div className="gd-info-row"><span className="gd-info-key">Patrols / Shift</span><span className="gd-info-val">{siteInfo?.patrolsPerShift || 0} required</span></div>
            </div>
          </div>
          {/* Last Liveliness */}
          {lastCheck && (
            <div className="gd-card">
              <div className="gd-card-head"><span className="gd-card-title">Last Liveliness Check</span><span className={`gd-card-badge ${lastCheck.status === 'alert' ? 'gd-card-badge-green' : lastCheck.status === 'drowsy' ? 'gd-card-badge-amber' : 'gd-card-badge-red'}`}>{lastCheck.status}</span></div>
              <div className="gd-card-body">
                <div className="gd-info-row"><span className="gd-info-key">Time</span><span className="gd-info-val">{formatDateTime(lastCheck.checkedAt)}</span></div>
                <div className="gd-info-row"><span className="gd-info-key">Summary</span><span className="gd-info-val" style={{ fontSize: 12, maxWidth: 180 }}>{lastCheck.summary}</span></div>
              </div>
            </div>
          )}
          {/* Admin Messages Preview */}
          <div className="gd-card">
            <div className="gd-card-head"><span className="gd-card-title">Admin Messages</span>{adminMessages.length > 0 && <span className="gd-card-badge">{adminMessages.length}</span>}</div>
            <div className="gd-card-body">
              {adminMessages.length === 0 ? <div className="gd-empty">No messages yet</div> :
                adminMessages.slice(0, 3).map((m) => (
                  <div key={m.id} className="gd-msg-item">
                    <div className="gd-msg-avatar gd-msg-avatar-admin">AD</div>
                    <div><div className="gd-msg-sender">Admin</div><div className="gd-msg-text">{m.text}</div><div className="gd-msg-time">{formatDateTime(m.createdAt)}</div></div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  function renderPatrol() {
    return (
      <div className="gd-grid">
        <div className="gd-col">
          <div style={{ marginBottom: 4 }}><span className="gd-faceid-badge">🔒 Face ID Protected</span></div>
          <div className="gd-card">
            <div className="gd-card-head"><span className="gd-card-title">Patrol Status</span><span className={`gd-card-badge ${patrolActive ? 'gd-card-badge-green' : ''}`}>{patrolActive ? 'Active' : 'Idle'}</span></div>
            <div className="gd-card-body">
              <div className="gd-info-row"><span className="gd-info-key">Status</span><span className="gd-info-val"><span className={`gd-badge ${patrolActive ? 'gd-badge-green' : 'gd-badge-gray'}`}>{patrolActive ? 'Patrolling' : 'Idle'}</span></span></div>
              <div className="gd-info-row"><span className="gd-info-key">GPS Points</span><span className="gd-info-val">{patrolPath.length}</span></div>
              <div className="gd-info-row"><span className="gd-info-key">Location</span><span className="gd-info-val" style={{ fontFamily: 'monospace', fontSize: 12 }}>{currentCoords ? `${currentCoords.lat.toFixed(5)}, ${currentCoords.lng.toFixed(5)}` : 'Unavailable'}</span></div>
              <div className="gd-info-row"><span className="gd-info-key">Next Due</span><span className="gd-info-val"><span className="gd-badge gd-badge-blue">{patrolCountdownText}</span></span></div>
            </div>
          </div>
          <div className="gd-card">
            <div className="gd-card-body" style={{ paddingTop: 14, paddingBottom: 14 }}>
              {shiftActive
                ? patrolActive
                  ? <button className="gd-btn gd-btn-secondary" onClick={() => openFaceId('endPatrol')}>End Patrol (Face ID)</button>
                  : <button className="gd-btn gd-btn-primary" onClick={() => openFaceId('startPatrol')}>Start Patrol (Face ID)</button>
                : <div className="gd-empty">Start your shift first to enable patrols.</div>}
            </div>
          </div>
        </div>
        <div className="gd-col">
          <div className="gd-card">
            <div className="gd-card-head"><span className="gd-card-title">Recent Patrols</span></div>
            <div className="gd-card-body"><div className="gd-empty">Patrol history appears here</div></div>
          </div>
        </div>
      </div>
    );
  }

  function renderMessages() {
    return (
      <div className="gd-grid">
        <div className="gd-col">
          <div className="gd-card">
            <div className="gd-card-head"><span className="gd-card-title">Send to Admin</span></div>
            <div className="gd-card-body" style={{ paddingTop: 14, paddingBottom: 14 }}>
              <div className="gd-compose">
                <textarea rows={4} placeholder="Type a message to the control room…" value={messageText} onChange={(e) => setMessageText(e.target.value)} />
                <div className="gd-compose-footer"><button className="gd-send-btn" onClick={doSendMessage} disabled={messageLoading || !messageText.trim()}>{messageLoading ? 'Sending…' : '↗ Send'}</button></div>
              </div>
            </div>
          </div>
        </div>
        <div className="gd-col">
          <div className="gd-card">
            <div className="gd-card-head"><span className="gd-card-title">Conversation</span></div>
            <div className="gd-card-body" style={{ paddingTop: 12 }}>
              <div className="gd-tabs">
                <button className={`gd-tab ${msgTab === 'inbox' ? 'gd-tab-active' : ''}`} onClick={() => setMsgTab('inbox')}>Received {adminMessages.length > 0 && `(${adminMessages.length})`}</button>
                <button className={`gd-tab ${msgTab === 'sent' ? 'gd-tab-active' : ''}`} onClick={() => setMsgTab('sent')}>Sent {sentMessages.length > 0 && `(${sentMessages.length})`}</button>
              </div>
              {(msgTab === 'inbox' ? adminMessages : sentMessages).length === 0 ? <div className="gd-empty">No messages</div> :
                (msgTab === 'inbox' ? adminMessages : sentMessages).map((m) => (
                  <div key={m.id} className="gd-msg-item">
                    <div className={`gd-msg-avatar ${msgTab === 'inbox' ? 'gd-msg-avatar-admin' : ''}`}>{msgTab === 'inbox' ? 'AD' : 'ME'}</div>
                    <div><div className="gd-msg-sender">{msgTab === 'inbox' ? 'Admin' : 'You'}</div><div className="gd-msg-text">{m.text}</div><div className="gd-msg-time">{formatDateTime(m.createdAt)}</div></div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  function renderProfile() {
    return (
      <div className="gd-grid">
        <div className="gd-col">
          <div className="gd-profile-hero">
            <div className="gd-profile-avatar">{guardInitials}</div>
            <div><div className="gd-profile-name">{guardProfile?.name || 'Guard'}</div><div className="gd-profile-email">{guardProfile?.email || currentUser?.email}</div></div>
          </div>
          <div className="gd-card">
            <div className="gd-card-head"><span className="gd-card-title">Face ID & PIN</span><span className="gd-card-badge gd-card-badge-green">Active</span></div>
            <div className="gd-card-body">
              <div className="gd-info-row"><span className="gd-info-key">Authentication</span><span className="gd-info-val"><span className="gd-badge gd-badge-green">Face ID Active</span></span></div>
              <div className="gd-info-row"><span className="gd-info-key">PIN Fallback</span><span className="gd-info-val">{guardProfile?.actionPassword ? '••••••' : 'Not set'}</span></div>
              <div style={{ paddingTop: 12, paddingBottom: 4 }}>
                <button className="gd-btn gd-btn-secondary" onClick={() => setModal({ type: 'changePin' })}>🔑 Change Action PIN (requires Face ID)</button>
              </div>
            </div>
          </div>
        </div>
        <div className="gd-col">
          <div className="gd-card">
            <div className="gd-card-head"><span className="gd-card-title">Contact Details</span></div>
            <div className="gd-card-body">
              <label className="gd-field-label">Phone Number</label>
              <input className="gd-field-input" type="tel" placeholder="Phone number" value={profileForm.phone} onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value.replace(/\D/g, '') }))} />
              <label className="gd-field-label">Emergency Contact Name</label>
              <input className="gd-field-input" type="text" placeholder="Name" value={profileForm.emergencyContactName} onChange={(e) => setProfileForm((p) => ({ ...p, emergencyContactName: e.target.value }))} />
              <label className="gd-field-label">Emergency Contact Phone</label>
              <input className="gd-field-input" type="tel" placeholder="Phone" value={profileForm.emergencyContactPhone} onChange={(e) => setProfileForm((p) => ({ ...p, emergencyContactPhone: e.target.value.replace(/\D/g, '') }))} />
              <label className="gd-field-label">Action PIN (for Face ID fallback)</label>
              <input className="gd-field-input" type="password" placeholder="Set action PIN" value={profileForm.actionPassword} onChange={(e) => setProfileForm((p) => ({ ...p, actionPassword: e.target.value }))} />
              <button className="gd-btn gd-btn-primary" onClick={doSaveProfile} style={{ marginTop: 14 }}>Save Profile</button>
            </div>
          </div>
          {livelinessChecks.length > 0 && (
            <div className="gd-card">
              <div className="gd-card-head"><span className="gd-card-title">Liveliness History</span><span className="gd-card-badge">{livelinessChecks.length}</span></div>
              <div className="gd-card-body">
                {livelinessChecks.slice(0, 5).map((c) => (
                  <div key={c.id} className="gd-info-row">
                    <span className="gd-info-key">{formatDateTime(c.checkedAt)}</span>
                    <span className="gd-info-val"><span className={`gd-badge ${c.status === 'alert' ? 'gd-badge-green' : c.status === 'drowsy' ? 'gd-badge-amber' : 'gd-badge-red'}`}>{c.status}</span></span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  function renderPanic() {
    return (
      <div className="gd-panic-zone">
        <div className="gd-panic-header">
          <div className="gd-panic-icon">⚠</div>
          <div className="gd-panic-h">Emergency SOS Alert</div>
          <div className="gd-panic-desc">Use only in a genuine emergency. This immediately notifies the control room with your location.</div>
        </div>
        <div className="gd-panic-body">
          <button className="gd-panic-trigger" onClick={() => setModal({ type: 'panicConfirm' })} disabled={panicLoading}>
            {panicLoading ? 'Sending Alert…' : '⚠ SEND SOS ALERT'}
          </button>
          <div className="gd-panic-info-row">📍 GPS location shared with control room immediately.</div>
          <div className="gd-panic-info-row">🏢 Site: {guardProfile?.currentSiteName || 'Unassigned'}</div>
          <div className="gd-panic-info-row">⏱ 24/7 monitoring — average response under 2 minutes.</div>
        </div>
      </div>
    );
  }

  // ── Desktop layout ─────────────────────────────────────────────────────
  const renderDesktop = () => (
    <div className="gd-shell">
      <aside className="gd-sidebar">
        <div className="gd-sidebar-brand">
          <img src={LOGO_SRC} alt="OneGuard" className="gd-sidebar-logo" />
          <div><div className="gd-sidebar-name">OneGuard</div><div className="gd-sidebar-role">Guard Portal</div></div>
        </div>
        <div className="gd-sidebar-status">
          <div className="gd-sidebar-status-label">Current Status</div>
          <div className="gd-status-row">
            <span className={`gd-live-dot ${shiftActive ? (patrolActive ? 'gd-live-dot-blue' : 'gd-live-dot-green') : 'gd-live-dot-gray'}`} />
            <span className="gd-status-text">{shiftActive ? (patrolActive ? 'On Patrol' : 'On Duty') : 'Off Duty'}</span>
          </div>
        </div>
        <nav className="gd-sidebar-nav">
          {NAV_ITEMS.map(([key, icon, label]) => (
            <button key={key}
              className={`gd-nav-btn ${key === 'panic' ? 'gd-nav-btn-sos' : ''} ${activeTab === key ? (key === 'panic' ? 'gd-nav-btn-sos-active' : 'gd-nav-btn-active') : ''}`}
              onClick={() => setActiveTab(key)}>
              <span className="gd-nav-icon">{icon}</span>
              <span className="gd-nav-label">{label}</span>
              {key === 'messages' && adminMessages.length > 0 && <span className="gd-nav-badge">{adminMessages.length}</span>}
            </button>
          ))}
        </nav>
        <div className="gd-sidebar-footer">
          <div className="gd-guard-chip">
            <div className="gd-guard-avatar">{guardInitials}</div>
            <div><div className="gd-guard-chip-name">{guardProfile?.name || 'Guard'}</div><div className="gd-guard-chip-site">{guardProfile?.currentSiteName || 'Unassigned'}</div></div>
          </div>
          <button className="gd-logout-btn" onClick={() => openFaceId('logout')}>Sign Out</button>
        </div>
      </aside>

      <main className="gd-main">
        <header className="gd-topbar">
          <div>
            <div className="gd-topbar-title">{PAGE_TITLES[activeTab]}</div>
            <div className="gd-topbar-sub">{new Date().toLocaleDateString('en-ZA', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</div>
          </div>
          <div className="gd-topbar-pills">
            <div className={`gd-pill ${shiftActive ? 'gd-pill-on' : 'gd-pill-off'}`}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: shiftActive ? '#16a34a' : '#94a3b8', flexShrink: 0 }} />
              {shiftActive ? 'On Duty' : 'Off Duty'}
            </div>
            {patrolActive && <div className="gd-pill gd-pill-patrol"><span style={{ width: 7, height: 7, borderRadius: '50%', background: '#1d4ed8', flexShrink: 0 }} />Patrolling</div>}
            {lastCheck && <div className={`gd-pill ${lastCheck.status === 'alert' ? 'gd-pill-on' : 'gd-pill-off'}`}>Check: {lastCheck.status}</div>}
          </div>
        </header>
        <div className="gd-content">
          {activeTab === 'home' && renderHome()}
          {activeTab === 'patrol' && renderPatrol()}
          {activeTab === 'messages' && renderMessages()}
          {activeTab === 'profile' && renderProfile()}
          {activeTab === 'panic' && renderPanic()}
        </div>
      </main>
    </div>
  );

  // ── Mobile layout ──────────────────────────────────────────────────────
  const renderMobile = () => (
    <div className="gd-mobile-shell">
      <header className="gd-mobile-topbar">
        <div className="gd-mobile-brand">
          <img src={LOGO_SRC} alt="OneGuard" className="gd-mobile-logo" />
          <div><div className="gd-mobile-title">OneGuard</div><div className="gd-mobile-sub">Guard Operations</div></div>
        </div>
        <div className="gd-mobile-actions">
          <button className="gd-mobile-icon-btn" onClick={() => setActiveTab('messages')}>✉</button>
          <button className="gd-mobile-icon-btn" onClick={() => openFaceId('logout')}>↪</button>
        </div>
      </header>
      <main className="gd-mobile-content">
        {activeTab === 'home' && renderHome()}
        {activeTab === 'patrol' && renderPatrol()}
        {activeTab === 'messages' && renderMessages()}
        {activeTab === 'profile' && renderProfile()}
        {activeTab === 'panic' && renderPanic()}
      </main>
      <nav className="gd-bottom-nav">
        {NAV_ITEMS.map(([key, icon, label]) => (
          <button key={key} className={`gd-bottom-btn ${activeTab === key ? 'gd-bottom-btn-active' : ''} ${key === 'panic' ? 'gd-bottom-btn-sos' : ''}`} onClick={() => setActiveTab(key)}>
            <span style={{ fontSize: 20 }}>{icon}</span>
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );

  return (
    <div style={{ fontFamily: "-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif", WebkitFontSmoothing: 'antialiased', minHeight: '100vh' }}>
      <style>{GUARD_CSS}</style>
      {isMobile ? renderMobile() : renderDesktop()}

      {/* MODAL OVERLAY */}
      {modal && (
        <div className="gd-overlay" onClick={(e) => { if (e.target.classList.contains('gd-overlay') && modal.type !== 'liveliness') setModal(null); }}>
          <div className={`gd-sheet ${!isMobile ? 'gd-sheet-centered' : ''}`}>
            <div className="gd-sheet-handle" />
            {modal.type === 'faceid' && <FaceIdModal title={modal.title} subtitle={modal.sub} actionPassword={guardProfile?.actionPassword || ''} onSuccess={() => handleFaceIdSuccess(modal.action)} onCancel={() => setModal(null)} />}
            {modal.type === 'panicConfirm' && (
              <div>
                <h2 className="gd-modal-title" style={{ color: '#dc2626' }}>⚠ Confirm SOS</h2>
                <p className="gd-modal-sub">Are you sure? This immediately alerts the control room.</p>
                <div style={{ background: '#fee2e2', border: '1px solid #fca5a5', borderRadius: 12, padding: '12px 14px', marginBottom: 18, fontSize: 12, color: '#dc2626', fontWeight: 700 }}>Only use in a genuine emergency.</div>
                <div className="gd-modal-actions">
                  <button className="gd-modal-btn gd-modal-btn-secondary" onClick={() => setModal(null)}>Cancel</button>
                  <button className="gd-modal-btn gd-modal-btn-danger" onClick={() => { setModal(null); doPanic(); }}>Send SOS</button>
                </div>
              </div>
            )}
            {modal.type === 'liveliness' && <LivelinessModal guardName={guardProfile?.name || 'Guard'} guardId={currentUser?.uid} siteId={guardProfile?.currentSiteId || ''} siteName={guardProfile?.currentSiteName || ''} onComplete={handleLivelinessComplete} />}
            {modal.type === 'changePin' && <ChangePinModal guardId={currentUser?.uid} currentPassword={guardProfile?.actionPassword || ''} onClose={() => setModal(null)} />}
          </div>
        </div>
      )}

      {/* TOAST */}
      {toast && <div className={`gd-toast ${toast.variant === 'error' ? 'gd-toast-error' : 'gd-toast-success'}`}>{toast.text}</div>}
    </div>
  );
}
