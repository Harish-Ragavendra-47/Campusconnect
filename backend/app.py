import os
from uuid import UUID

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from postgrest import APIError
from supabase import Client, create_client

load_dotenv()

app = Flask(__name__)

supabase_url = os.environ.get("SUPABASE_URL")
supabase_key = os.environ.get("SUPABASE_PUBLISHABLE_KEY")
if not supabase_url or not supabase_key:
    raise RuntimeError("SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be set")

supabase: Client = create_client(supabase_url, supabase_key)


@app.after_request
def allow_cross_origin_requests(response):
    # The API is intentionally public, as requested. Browsers may call it from
    # any origin; the caller must still supply IDs for user-scoped operations.
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, DELETE, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
    response.headers["Access-Control-Max-Age"] = "600"
    return response


def valid_uuid(value):
    try:
        return str(UUID(str(value)))
    except (ValueError, TypeError, AttributeError):
        return None


def api_error(error, status=500):
    return jsonify({"error": getattr(error, "message", str(error))}), status


@app.get("/")
def index():
    return jsonify({"service": "Campus Connect API", "endpoints": [
        "GET /api/events",
        "GET /api/events/<id>",
        "POST /api/registrations",
        "DELETE /api/registrations",
        "GET /api/me/registrations?user_id=<uuid>",
        "GET /api/events/<id>/registrations?organizer_id=<uuid>",
    ]})


@app.get("/healthz")
def health_check():
    return jsonify({"status": "ok"})


@app.get("/api/events")
def list_events():
    try:
        query = supabase.table("events").select("*")
        status = request.args.get("status")
        if status:
            query = query.eq("status", status)
        result = query.execute()

        events = []
        for event in result.data:
            count_result = (supabase.table("registrations").select("id", count="exact")
                            .eq("event_id", event["id"]).execute())
            registered_count = count_result.count or 0
            capacity = event.get("capacity")
            events.append({
                **event,
                "registered_count": registered_count,
                "available_seats": (max(0, capacity - registered_count)
                                    if capacity is not None else None),
            })

        return jsonify({"events": events})
    except APIError as error:
        return api_error(error)


@app.get("/api/events/<event_id>")
def get_event(event_id):
    event_id = valid_uuid(event_id)
    if not event_id:
        return jsonify({"error": "event id must be a valid UUID"}), 400
    try:
        result = supabase.table("events").select("*").eq("id", event_id).limit(1).execute()
        if not result.data:
            return jsonify({"error": "event not found"}), 404
        return jsonify({"event": result.data[0]})
    except APIError as error:
        return api_error(error)


@app.post("/api/registrations")
def create_registration():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "request body must be a JSON object"}), 400

    user_id = valid_uuid(body.get("user_id"))
    event_id = valid_uuid(body.get("event_id"))
    if not user_id or not event_id:
        return jsonify({"error": "user_id and event_id must be valid UUIDs"}), 400

    try:
        event_result = supabase.table("events").select("id,capacity,status").eq("id", event_id).limit(1).execute()
        if not event_result.data:
            return jsonify({"error": "event not found"}), 404
        event = event_result.data[0]
        if str(event.get("status", "")).lower() in {"closed", "cancelled", "canceled"}:
            return jsonify({"error": "registrations are closed for this event"}), 409

        existing = (supabase.table("registrations").select("id")
                    .eq("user_id", user_id).eq("event_id", event_id).limit(1).execute())
        if existing.data:
            return jsonify({"error": "user is already registered for this event"}), 409

        capacity = event.get("capacity")
        if capacity is not None:
            attendees = (supabase.table("registrations").select("id", count="exact")
                         .eq("event_id", event_id).execute())
            if attendees.count is not None and attendees.count >= capacity:
                return jsonify({"error": "event is at capacity"}), 409

        created = supabase.table("registrations").insert({
            "user_id": user_id,
            "event_id": event_id,
        }).execute()
        if not created.data:
            return jsonify({"error": "registration could not be created"}), 500
        return jsonify({"registration": created.data[0]}), 201
    except APIError as error:
        # The database should also enforce uniqueness on (user_id, event_id).
        code = str(getattr(error, "code", ""))
        if code == "23505":
            return api_error(error, 409)
        return api_error(error)


@app.delete("/api/registrations")
def delete_registration():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "request body must be a JSON object"}), 400

    user_id = valid_uuid(body.get("user_id"))
    event_id = valid_uuid(body.get("event_id"))
    if not user_id or not event_id:
        return jsonify({"error": "user_id and event_id must be valid UUIDs"}), 400

    try:
        deleted = (supabase.table("registrations").delete()
                   .eq("user_id", user_id).eq("event_id", event_id)
                   .select("id").execute())
        if not deleted.data:
            return jsonify({"error": "registration not found"}), 404
        return jsonify({
            "message": "registration removed",
            "registration_id": deleted.data[0]["id"],
        })
    except APIError as error:
        return api_error(error)


@app.get("/api/me/registrations")
def my_registrations():
    user_id = valid_uuid(request.args.get("user_id"))
    if not user_id:
        return jsonify({"error": "user_id query parameter must be a valid UUID"}), 400
    try:
        result = (supabase.table("registrations").select("*,events(*)")
                  .eq("user_id", user_id).order("created_at", desc=True).execute())
        return jsonify({"registrations": result.data})
    except APIError as error:
        return api_error(error)


@app.get("/api/events/<event_id>/registrations")
def event_registrations(event_id):
    event_id = valid_uuid(event_id)
    organizer_id = valid_uuid(request.args.get("organizer_id"))
    if not event_id:
        return jsonify({"error": "event id must be a valid UUID"}), 400
    if not organizer_id:
        return jsonify({"error": "organizer_id query parameter must be a valid UUID"}), 400
    try:
        event_result = (supabase.table("events").select("id,organizer_id")
                        .eq("id", event_id).limit(1).execute())
        if not event_result.data:
            return jsonify({"error": "event not found"}), 404
        if event_result.data[0].get("organizer_id") != organizer_id:
            return jsonify({"error": "organizer_id does not own this event"}), 403

        result = (supabase.table("registrations")
                  .select("id,user_id,created_at,users(id,email,role)")
                  .eq("event_id", event_id).order("created_at", desc=True).execute())
        return jsonify({"registrations": result.data})
    except APIError as error:
        return api_error(error)


if __name__ == "__main__":
    app.run(debug=os.environ.get("FLASK_DEBUG", "false").lower() == "true")
