#!/usr/bin/with-contenv bashio

# Read config
EXPORT_PATH=$(bashio::config 'auto_export_path')
USE_HA_TOKEN=$(bashio::config 'ha_token_env')

# Create export directory if needed
mkdir -p "${EXPORT_PATH}"

# Pass HA supervisor token to Node server
export HA_TOKEN="${SUPERVISOR_TOKEN}"
export HA_HOST="http://supervisor/core"
export EXPORT_PATH="${EXPORT_PATH}"
export PORT=7842

bashio::log.info "Starting Heizungsschema Studio on port 7842..."
bashio::log.info "SVG Export-Pfad: ${EXPORT_PATH}"

exec node /app/server.js
