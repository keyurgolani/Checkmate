#!/bin/sh
set -eu

# PocketBase entrypoint
#
# The first start creates the superuser from PB_ADMIN_EMAIL and
# PB_ADMIN_PASSWORD. There is no default: without them the container stops.
# The demo user is created by the Next.js app once the schema is in place.

PB_ROOT="${PB_ROOT:-/pb}"
SETUP_MARKER="$PB_ROOT/pb_data/.setup_complete"

fail() {
    echo "ERROR: $1" >&2
    echo "Set it in the .env file next to docker-compose.yml and start again." >&2
    echo "A strong value can be generated with: openssl rand -base64 32" >&2
    exit 1
}

# SHA-256 of the password that earlier versions shipped as a default
RETIRED_DEFAULT="dbea884e6adcb2de51dc48d327630336fdc386561a3787199ce7754efc5aef47"
is_retired_default() {
    [ "$(printf %s "${PB_ADMIN_PASSWORD:-}" | sha256sum | cut -d' ' -f1)" = "$RETIRED_DEFAULT" ]
}

if [ ! -f "$SETUP_MARKER" ]; then
    [ -n "${PB_ADMIN_EMAIL:-}" ] || fail "PB_ADMIN_EMAIL is not set."
    [ -n "${PB_ADMIN_PASSWORD:-}" ] || fail "PB_ADMIN_PASSWORD is not set."
    [ "${#PB_ADMIN_PASSWORD}" -ge 12 ] || fail "PB_ADMIN_PASSWORD must have at least 12 characters."
    if is_retired_default; then fail "PB_ADMIN_PASSWORD is a published default."; fi

    echo "New database: creating the superuser..."
    "$PB_ROOT/pocketbase" superuser upsert "$PB_ADMIN_EMAIL" "$PB_ADMIN_PASSWORD" >/dev/null
    touch "$SETUP_MARKER"
elif is_retired_default; then
    echo "WARNING: PB_ADMIN_PASSWORD is a published default. Change the superuser password now:" >&2
    echo "see 'Changing the admin password' in docs/DEPLOYMENT.md" >&2
fi

# --automigrate=0: rules are managed by pb_migrations and pb_schema.json, so
# changes made over the API must not write migration files into the container.
echo "Starting PocketBase..."
exec "$PB_ROOT/pocketbase" serve --http=0.0.0.0:8090 --automigrate=0
