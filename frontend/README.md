# Campus Connect frontend

React + Vite frontend for the Campus Connect Flask API.

## Local development

1. Install Node.js 20 or newer.
2. Run `npm install` in this folder.
3. Copy `.env.example` to `.env.local` and set `VITE_API_URL`.
4. Run `npm run dev`.

The app calls the Render API over HTTPS. It polls events, registrations, and selected organizer attendee lists every 15 seconds. Student and organizer UUIDs are identifiers only; this app does not authenticate users.

## Vercel

Import this repository into Vercel and set the project Root Directory to `frontend`. Vercel uses `vercel.json` with `npm run build` and the `dist` output directory. Add `VITE_API_URL=https://campusconnect-uv7a.onrender.com` to Preview and Production environment variables, then redeploy after changing environment variables.

The SPA rewrite in `vercel.json` routes direct page requests to `index.html`.

## API support

Current supported API actions are event browsing, student registration, deregistration, a student's registration list, and an organizer's attendee list. The current Flask API has no event create/edit/close/delete routes, so the organizer view reports that limit instead of showing nonfunctional controls. The API now includes registered counts and available seats on `GET /api/events`; registration is disabled in the UI at zero seats, and the API returns a capacity conflict if a race fills the event before the request completes.
