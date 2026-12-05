#!/bin/bash
set -e

APP_DIR="/opt/CubeBase-Linux"
BIN_PATH="${APP_DIR}/cubebase-linux"
SANDBOX_PATH="${APP_DIR}/chrome-sandbox"

if type update-alternatives >/dev/null 2>&1; then
  if [ -L '/usr/bin/cubebase-linux' ] && [ -e '/usr/bin/cubebase-linux' ] && [ "$(readlink '/usr/bin/cubebase-linux')" != '/etc/alternatives/cubebase-linux' ]; then
    rm -f '/usr/bin/cubebase-linux'
  fi
  update-alternatives --install '/usr/bin/cubebase-linux' 'cubebase-linux' "${BIN_PATH}" 100 || ln -sf "${BIN_PATH}" '/usr/bin/cubebase-linux'
else
  ln -sf "${BIN_PATH}" '/usr/bin/cubebase-linux'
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
