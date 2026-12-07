#!/bin/sh
set -eu

psql --username "$POSTGRES_USER" --dbname postgres --set ON_ERROR_STOP=1 \
  --set "app_password=$CLIPPED_DB_PASSWORD" <<'SQL'
CREATE ROLE clipped LOGIN PASSWORD :'app_password';
CREATE DATABASE clipped OWNER clipped;
REVOKE ALL ON DATABASE clipped FROM PUBLIC;
SQL
