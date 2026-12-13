#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="${1:-}"

if [[ -z "$VERSION" ]]; then
  echo "Usage: ./scripts/release-apk.sh <version> [notes]"
  echo "Example: ./scripts/release-apk.sh 0.4.1"
  exit 1
fi

VERSION="${VERSION#v}"
TAG="v${VERSION}"
APK_NAME="Sonata-${TAG}-arm64.apk"
APK_OUT="${ROOT_DIR}/${APK_NAME}"
NOTES="${2:-}"

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"

echo "==> Building release APK (${TAG}, arm64-v8a)..."
cd "${ROOT_DIR}/apps/mobile/android"
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a

cp "${ROOT_DIR}/apps/mobile/android/app/build/outputs/apk/release/app-release.apk" "${APK_OUT}"
echo "==> Copied APK to ${APK_OUT}"

cd "${ROOT_DIR}"
if [[ -n "$NOTES" ]]; then
  gh release create "${TAG}" "${APK_OUT}" \
    --title "Sonata ${TAG}" \
    --notes "${NOTES}" \
    --latest
else
  gh release create "${TAG}" "${APK_OUT}" \
    --title "Sonata ${TAG}" \
    --generate-notes \
    --latest
fi

echo "==> Published GitHub Release ${TAG}!"
