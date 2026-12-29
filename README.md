# Campus Connect API

A Flask API for reading campus events and managing event registrations. Event and registration data are stored in Supabase.

## Requirements

- Python 3.13 (or a compatible Python version)
- A Supabase project with the tables and policies used by the API

## Run locally

1. Create and activate a virtual environment from `backend/`.
2. Install dependencies with `pip install -r requirements.txt`.
3. Copy `.env.example` to `.env` and set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`.
4. Start the API with `python app.py`.

The API runs locally at `http://127.0.0.1:5000`. The `/healthz` endpoint returns a simple health response without contacting Supabase.

## API routes

- `GET /` — service information and endpoint list
- `GET /healthz` — health check
- `GET /api/events` — list events; optional `status` query parameter
- `GET /api/events/<id>` — get one event
- `POST /api/registrations` — create a registration using JSON `user_id` and `event_id`
- `GET /api/me/registrations?user_id=<uuid>` — list a user's registrations
- `GET /api/events/<id>/registrations?organizer_id=<uuid>` — list registrations for an event after checking the organizer ID

## Deploy to Render

The repository includes a Blueprint in `render.yaml`. In Render, create a new Blueprint and select this repository. The Blueprint configures a Python web service with `backend/` as its root, installs `backend/requirements.txt`, starts Gunicorn, and checks `/healthz`.

Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` as Render environment variables when prompted. Keep the actual values in Render and local `.env` files; do not commit them. The Supabase project must expose the required tables and allow the API's configured key and database policies to perform the requested operations.

## Upload to GitHub

Initialize a repository if needed, review `git status` to confirm `.env`, virtual environments, and local tooling folders are ignored, then commit and push the project to your GitHub repository.
