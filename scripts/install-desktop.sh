#!/bin/bash
set -euo pipefail

if [[ "$(uname -s)" != Darwin ]]; then
  printf '%s\n' 'This installer currently supports macOS only.' >&2
  exit 1
fi
if [[ "$(id -u)" == 0 ]]; then
  printf '%s\n' 'Run the installer as your normal user, not with sudo.' >&2
  exit 1
fi
project=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
if ! command -v brew >/dev/null 2>&1; then
  if [[ -x /opt/homebrew/bin/brew ]]; then
    eval "$(/opt/homebrew/bin/brew shellenv)"
  elif [[ -x /usr/local/bin/brew ]]; then
    eval "$(/usr/local/bin/brew shellenv)"
  else
    printf '%s\n' 'Homebrew is required to install the application toolchain. Its official installer may ask for your administrator password.'
    /bin/bash -c "$(/usr/bin/curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
    if [[ -x /opt/homebrew/bin/brew ]]; then
      eval "$(/opt/homebrew/bin/brew shellenv)"
    else
      eval "$(/usr/local/bin/brew shellenv)"
    fi
  fi
fi
brew install git python@3.13 node@22 oven-sh/bun/bun
export PATH="$(brew --prefix node@22)/bin:$(brew --prefix python@3.13)/bin:$(brew --prefix)/bin:$PATH"
exec node "$project/scripts/install-desktop.mjs" "$project"
