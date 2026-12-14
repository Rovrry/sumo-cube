#!/bin/bash
set -e

APP_DIR="/opt/SuMo-Cube"
BIN_PATH="${APP_DIR}/sumo-cube"
SANDBOX_PATH="${APP_DIR}/chrome-sandbox"

if type update-alternatives >/dev/null 2>&1; then
  if [ -L '/usr/bin/sumo-cube' ] && [ -e '/usr/bin/sumo-cube' ] && [ "$(readlink '/usr/bin/sumo-cube')" != '/etc/alternatives/sumo-cube' ]; then
    rm -f '/usr/bin/sumo-cube'
  fi
  update-alternatives --install '/usr/bin/sumo-cube' 'sumo-cube' "${BIN_PATH}" 100 || ln -sf "${BIN_PATH}" '/usr/bin/sumo-cube'
else
  ln -sf "${BIN_PATH}" '/usr/bin/sumo-cube'
fi

# Ensure SUID sandbox permissions so unprivileged users can launch safely
# on Ubuntu 24.04+/26.04 where AppArmor restricts unprivileged user namespaces.
if [ -f "${SANDBOX_PATH}" ]; then
  chown root:root "${SANDBOX_PATH}" || true
  chmod 4755 "${SANDBOX_PATH}" || true
fi

if hash update-mime-database 2>/dev/null; then
  update-mime-database /usr/share/mime || true
fi

if hash update-desktop-database 2>/dev/null; then
  update-desktop-database /usr/share/applications || true
fi

if hash gtk-update-icon-cache 2>/dev/null; then
  gtk-update-icon-cache -f -t /usr/share/icons/hicolor || true
fi
