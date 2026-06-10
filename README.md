# OneGuard v2.0 — Security Operations Platform

## Quick Start

```bash
cd OneGuard-main
npm install
npm start
```

Opens at http://localhost:3000

## Run on Your Phone (same WiFi)
1. Run `npm start`
2. Find your PC IP: `ipconfig` (Windows) or `ifconfig` (Mac/Linux)
3. Open `http://YOUR_IP:3000` on your phone

## Deploy (free)
```bash
npm run build
npx netlify deploy --prod --dir=build
```

## Dependencies
| Package | Version | Purpose |
|---|---|---|
| react | ^18.2.0 | UI framework |
| react-dom | ^18.2.0 | DOM rendering |
| react-router-dom | ^6.23.0 | Page routing |
| react-scripts | ^5.0.1 | CRA build tooling |
| firebase | ^10.12.2 | Auth + Firestore database |
| leaflet | ^1.9.4 | Maps library |
| react-leaflet | ^4.2.1 | React bindings for Leaflet |
| web-vitals | ^5.2.0 | Performance monitoring |

## Firestore Collections Used
- `users` — role field: 'admin' | 'guard'
- `guards` — guard profiles, shift/patrol state, actionPassword
- `sites` — site locations and requirements
- `shifts` — shift records
- `patrols` — patrol records with GPS paths
- `deployments` — guard-to-site assignments
- `messages` — guard → admin messages
- `admin_messages` — admin → guard messages
- `panic_alerts` — SOS alerts
- `liveliness_checks` — AI alertness check results
- `security_events` — PIN change audit log

## Features
- **Responsive** — Desktop sidebar layout + mobile bottom nav (auto-switches at 768px)
- **Face ID** — Authenticates shift start/end, patrol start/end, and PIN changes
- **Liveliness Checks** — AI camera analysis (Claude Vision) triggered 2× per shift randomly
- **Admin Dashboard** — Map, Guards, Patrols, Liveliness tab, Messages
- **Guard Dashboard** — Dashboard, Patrol, Messages, Profile, SOS
- **Live GPS Tracking** — Records patrol path points
- **Panic Alerts** — Siren + instant admin notification
