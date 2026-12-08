#!/bin/bash
set -e

if [ "$1" = "remove" ] || [ "$1" = "purge" ]; then
  if type update-alternatives >/dev/null 2>&1; then
    update-alternatives --remove-all 'cubebase-linux' 2>/dev/null || true
  fi

  rm -f '/usr/bin/cubebase-linux' || true
  rm -rf '/opt/CubeBase-Linux' || true

  if hash update-mime-database 2>/dev/null; then
    update-mime-database /usr/share/mime || true
  fi

  if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications || true
  fi

  if hash gtk-update-icon-cache 2>/dev/null; then
    gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
  fi
fi
