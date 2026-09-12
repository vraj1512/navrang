#!/bin/bash
# Run the silver items import script inside the backend Docker container
# Usage: ./import_silver_items_docker.sh [csv_file] [--dry-run]

set -e

CSV_FILE="${1:-silver_items_template.csv}"
DRY_RUN=""
if [[ "$*" == *"--dry-run"* ]]; then
    DRY_RUN="--dry-run"
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Running import inside Docker container..."
echo "CSV: $CSV_FILE"
echo "Args: $DRY_RUN"

# Copy the script and CSV into the container and run it
docker cp "$SCRIPT_DIR/import_silver_items.py" nj-backend:/tmp/import_silver_items.py
docker cp "$SCRIPT_DIR/$CSV_FILE" nj-backend:/tmp/$CSV_FILE

# Run inside container using the same environment as the backend app
# This ensures MONGO_URL, DB_NAME and credentials are available
docker exec -it nj-backend env python3 /tmp/import_silver_items.py /tmp/$CSV_FILE $DRY_RUN
