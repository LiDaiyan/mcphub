#!/usr/bin/env bash
# Compatibility entry point for existing checkouts.
exec bash "$(dirname "$0")/../../start.sh" "$@"
