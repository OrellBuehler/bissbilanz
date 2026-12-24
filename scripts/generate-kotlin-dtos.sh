#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
TMP_DIR="$PROJECT_DIR/.openapi-gen-tmp"
OUTPUT_DIR="$PROJECT_DIR/mobile/shared/src/commonMain/kotlin/com/bissbilanz/api/generated/model"

# Pin the Docker image version
DOCKER_IMAGE="openapitools/openapi-generator-cli:v7.12.0"

# Clean previous output
rm -rf "$TMP_DIR" "$OUTPUT_DIR"
mkdir -p "$OUTPUT_DIR"

# Generate Kotlin DTOs via Docker (run as current user to avoid permission issues)
docker run --rm \
  -u "$(id -u):$(id -g)" \
  -v "$PROJECT_DIR:/work" \
  -w /work \
  "$DOCKER_IMAGE" generate \
  -i docs/openapi.json \
  -g kotlin \
  --library multiplatform \
  --global-property models \
  --additional-properties=serializationLibrary=kotlinx_serialization,packageName=com.bissbilanz.api.generated,modelPackage=com.bissbilanz.api.generated.model,dateLibrary=string \
  -o /work/.openapi-gen-tmp

# Copy model files from the generated output
SRC_DIR="$TMP_DIR/src/commonMain/kotlin/com/bissbilanz/api/generated/model"
if [ ! -d "$SRC_DIR" ]; then
  SRC_DIR="$TMP_DIR/src/main/kotlin/com/bissbilanz/api/generated/model"
fi

if [ -d "$SRC_DIR" ]; then
  cp -r "$SRC_DIR/"* "$OUTPUT_DIR/"
else
  echo "ERROR: Could not find generated model files in $TMP_DIR"
  rm -rf "$TMP_DIR"
  exit 1
fi

# Drop models the generator can't emit as valid Kotlin: the catalog endpoints
# use free-form additionalProperties schemas, which become `Map<String, Any>`
# properties (no kotlinx serializer) on a class extending final HashMap. The
# mobile apps don't call the catalog endpoints, so skip these models entirely.
rm -f "$OUTPUT_DIR"/CatalogByBarcode200Response.kt \
  "$OUTPUT_DIR"/CatalogByBarcode404Response.kt \
  "$OUTPUT_DIR"/CatalogSearch200Response.kt

# The admin endpoints are web-only (admin cookie session; bearer tokens get 404).
# Inline schemas are named after the admin* operationId, so the glob catches them.
rm -f "$OUTPUT_DIR"/Admin*.kt

# The stored year in review is free-form JSON the apps pass to the story page
# untouched (`RecapApi` reads it as a JsonObject).
rm -f "$OUTPUT_DIR"/RecapResponse*.kt

# Fix duplicate @Serializable annotation (openapi-generator multiplatform bug)
# and strip JVM-only imports. Use `sed -i.bak` (portable across GNU + BSD/macOS),
# then remove the backups.
find "$OUTPUT_DIR" -name '*.kt' -exec sed -i.bak 's/@Serializable@Serializable/@Serializable/' {} +
find "$OUTPUT_DIR" -name '*.kt' -exec sed -i.bak '/^import java\./d' {} +
find "$OUTPUT_DIR" -name '*.bak' -delete

# Format with ktlint 1.5.0 (the committed models are formatted with it, so CI
# diffs them byte for byte). ktlint -F exits non-zero on style issues it can't
# fix, which the generated code always has; only a missing binary is fatal.
if ! command -v ktlint &> /dev/null; then
  echo "ERROR: ktlint not found; install ktlint 1.5.0 (https://github.com/pinterest/ktlint/releases/tag/1.5.0)"
  rm -rf "$TMP_DIR"
  exit 1
fi
find "$OUTPUT_DIR" -name '*.kt' -print0 | xargs -0 ktlint -F 2>/dev/null || true

# Clean up temp directory
rm -rf "$TMP_DIR"

echo "Generated Kotlin DTOs in $OUTPUT_DIR"
