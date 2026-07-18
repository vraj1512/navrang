#!/bin/sh
set -eu

EXPECTED_ZIP_SHA256="d8c559d817c748b6301901d516b763df905d3b390a90944fbbcf6c398b55c391"
EXPECTED_JAR_SHA256="9c222ec8bca7b391bd9c80d46d75e2369cc74b39aa84d8fab2bd353c63dd9845"
JAR_ARCHIVE_PATH="AUTOID9U+UTouch/Development document + interfaces/sdk/uhf.jar"

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
DEFAULT_ZIP="$HOME/Downloads/AUTOID9U+UTouch (1).zip"
ZIP_PATH=${1:-$DEFAULT_ZIP}
DESTINATION="$PROJECT_DIR/app/libs/uhf.jar"
TEMP_JAR=$(mktemp "${TMPDIR:-/tmp}/navrang-seuic-uhf.XXXXXX.jar")
trap 'rm -f "$TEMP_JAR"' EXIT HUP INT TERM

if [ ! -f "$ZIP_PATH" ]; then
    echo "SEUIC SDK archive not found: $ZIP_PATH" >&2
    exit 1
fi

zip_sha=$(shasum -a 256 "$ZIP_PATH" | awk '{print $1}')
if [ "$zip_sha" != "$EXPECTED_ZIP_SHA256" ]; then
    echo "SEUIC SDK archive checksum mismatch; refusing to install" >&2
    exit 1
fi

if ! unzip -p "$ZIP_PATH" "$JAR_ARCHIVE_PATH" > "$TEMP_JAR"; then
    echo "Newer SEUIC SDK JAR was not found in the archive" >&2
    exit 1
fi

jar_sha=$(shasum -a 256 "$TEMP_JAR" | awk '{print $1}')
if [ "$jar_sha" != "$EXPECTED_JAR_SHA256" ]; then
    echo "SEUIC SDK JAR checksum mismatch; refusing to install" >&2
    exit 1
fi

mkdir -p "$(dirname -- "$DESTINATION")"
mv "$TEMP_JAR" "$DESTINATION"
trap - EXIT HUP INT TERM
echo "Installed verified SEUIC compile stub at $DESTINATION"
