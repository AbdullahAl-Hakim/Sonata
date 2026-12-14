#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BINARY_PATH="${ROOT_DIR}/apps/desktop/src-tauri/target/release/sonata-desktop"
ICON_128="${ROOT_DIR}/apps/desktop/src-tauri/icons/128x128.png"
ICON_256="${ROOT_DIR}/apps/desktop/src-tauri/icons/128x128@2x.png"

if [[ "${1:-}" == "--rebuild" || ! -f "${BINARY_PATH}" ]]; then
  echo "Building web frontend..."
  npm --prefix "${ROOT_DIR}" run build:web
  echo "Building Sonata Desktop (Rust release with embedded frontend)..."
  (cd "${ROOT_DIR}/apps/desktop/src-tauri" && cargo build --release --features custom-protocol)
fi

mkdir -p "${HOME}/.local/bin"
mkdir -p "${HOME}/.local/share/applications"
mkdir -p "${HOME}/.local/share/icons/hicolor/128x128/apps"
mkdir -p "${HOME}/.local/share/icons/hicolor/256x256/apps"
mkdir -p "${HOME}/.local/share/pixmaps"

install -Dm755 "${BINARY_PATH}" "${HOME}/.local/bin/sonata"
install -Dm644 "${ICON_128}" "${HOME}/.local/share/icons/hicolor/128x128/apps/sonata.png"
ICON_FINAL="${HOME}/.local/share/icons/hicolor/128x128/apps/sonata.png"
if [[ -f "${ICON_256}" ]]; then
  install -Dm644 "${ICON_256}" "${HOME}/.local/share/icons/hicolor/256x256/apps/sonata.png"
  ICON_FINAL="${HOME}/.local/share/icons/hicolor/256x256/apps/sonata.png"
fi
install -Dm644 "${ICON_FINAL}" "${HOME}/.local/share/pixmaps/sonata.png"

cat << EOF > "${HOME}/.local/share/applications/sonata.desktop"
[Desktop Entry]
Name=Sonata
Comment=Personal Music Listening Room
Exec=${HOME}/.local/bin/sonata
Icon=${ICON_FINAL}
Terminal=false
Type=Application
Categories=AudioVideo;Audio;Player;Music;
StartupWMClass=sonata-desktop
EOF

update-desktop-database "${HOME}/.local/share/applications" 2>/dev/null || true
gtk-update-icon-cache -f -t "${HOME}/.local/share/icons/hicolor" 2>/dev/null || true

echo "Sonata Desktop terpasang!"
echo "  Binary : ${HOME}/.local/bin/sonata"
echo "  Desktop: ${HOME}/.local/share/applications/sonata.desktop"
