# Deploy Clipped

Use the production Compose stack on a Linux host with Docker Engine, Docker Compose v2.24.4 or later, and a domain you control. The stack runs one Clipped instance, a PostgreSQL 17 database, and Caddy. Keep the database and media directory together when moving the instance. Only Caddy publishes ports.

## Start a new instance

1. Point your domain's DNS records at the server. Open TCP ports 80 and 443 so Caddy can issue and renew a certificate. UDP 443 is optional for HTTP/3. Caddy documents the certificate and DNS requirements in its [Automatic HTTPS guide](https://caddyserver.com/docs/automatic-https).
2. Download `compose.yml` and `.env.production.example` from the same Clipped release into an install directory. In that directory, create a private production environment file.

   ```sh
   umask 077
   cp .env.production.example .env.production
   ```

   Set `CLIPPED_IMAGE` to the versioned Docker Hub image in the release notes. Set `CLIPPED_DOMAIN` to the hostname without a scheme or path. Use `openssl rand -hex 32` three times to generate independent values for `POSTGRES_ADMIN_PASSWORD`, `CLIPPED_DB_PASSWORD`, and `SESSION_SECRET`. Keep those values private. Use a hex password for the database because Compose places it in a connection URI.

3. Start the services. Compose pulls any missing images.

   ```sh
   docker compose --env-file .env.production up -d --wait
   docker compose --env-file .env.production logs app
   ```

4. Open the newest **First-run setup** link from the logs and create the administrator. Keep the setup token private. Use your public HTTPS address for **Public URL**. Sign-ups start closed. In **Settings**, use **Check domain** to confirm the address reaches this instance.

5. Upload a sample clip, open its link in a signed-out browser, and check that playback and seeking work. To verify live Discord rendering, send a link to a clip you are comfortable sharing in a private Discord channel.

The app account in PostgreSQL owns the Clipped database and can run migrations. The database administrator is separate. Clipped runs as a non-root user with a read-only container filesystem. The named media volume is writable. Keep `caddy_data` to preserve TLS certificates and keys.

## Build from source

From a source checkout, use the same environment settings and set `CLIPPED_IMAGE=clipped:local`. Add the build override when you want to rebuild and start from that checkout.

```sh
docker compose --env-file .env.production -f compose.yml -f compose.build.yml up -d --build --wait
```

Once the image is built, the standard Compose commands below work with that local tag.

## Update or stop

Wait for transfers and renders to finish, then back up the instance before updating. Read the new release notes and use its Compose file. Set `CLIPPED_IMAGE` to the new version and start the services with the install command. Migrations run automatically. If a rollback crosses a schema change, restore the database and media together from the pre-update backup.

```sh
docker compose --env-file .env.production ps
docker compose --env-file .env.production logs --tail 100 app caddy
docker compose --env-file .env.production stop
```

Keep the named volumes during upgrades and stops. If you change the domain, update DNS and `CLIPPED_DOMAIN`, recreate the affected services, then update the saved **Public URL** in Settings. `CLIPPED_DOMAIN` seeds the Public URL on a fresh database. It does not overwrite an existing setting.

## Back up

Run these commands from the install directory on the Linux host. Schedule a short maintenance window so the database and files describe the same set of clips. Restrict access to the backup since it contains private media and account data.

```sh
umask 077
backup="backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$backup"
docker compose --env-file .env.production stop app
docker compose --env-file .env.production exec -T db pg_dump -U postgres -d clipped -Fc > "$backup/clipped.dump"
docker compose --env-file .env.production run --rm --no-deps -T --entrypoint tar app -C /data -czf - . > "$backup/media.tar.gz"
docker compose --env-file .env.production start app
```

Check that both commands produce valid archives before deleting an older backup. Store `.env.production` separately in protected storage. Preserving the session secret keeps valid sessions readable. Changing it signs users out. The default Caddy stack can obtain new certificates if its certificate volume is lost and the host still meets the issuance requirements.

## Restore to a fresh stack

Restore into empty database and media volumes. Use the same Clipped release that made the backup, then upgrade after checking it. These commands assume `.env.production` is ready and `$backup` points to the backup directory.

```sh
docker compose --env-file .env.production pull app
docker compose --env-file .env.production up -d --wait db
docker compose --env-file .env.production exec -T db pg_restore -U postgres -d clipped \
  --no-owner --role=clipped --exit-on-error < "$backup/clipped.dump"
docker compose --env-file .env.production run --rm --no-deps -T --entrypoint tar app \
  -C /data -xzf - < "$backup/media.tar.gz"
docker compose --env-file .env.production up -d --wait
```

If restoring a locally built release, build that release with the build override instead of pulling its app image.

For an existing development instance, stop writes and back up the development PostgreSQL database and media directory. The default development database uses the `clipped` role. Restore the dump and a tar archive of the contents of `data/` into the production stack. Once restored, update **Public URL** to the HTTPS address. Use a new production session secret and sign in again.

## Run behind your own proxy

Run the application image with a persistent volume at `/data`, a PostgreSQL account that owns the Clipped database, and production settings `DATABASE_URL`, `PUBLIC_URL`, and `SESSION_SECRET`. Terminate TLS at the proxy, preserve the request Host, set the usual forwarded headers, and configure `TRUST_PROXY` with the proxy's specific source IP or CIDR. Keep direct access to the app and database private. Production writes require HTTPS as seen through the trusted proxy. Allow streaming uploads of at least 50 MiB per request and forward HEAD and Range requests. Clipped uses the saved public HTTPS address for its share links. See [Caddy reverse proxy forwarding behavior](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#headers).

If the default Docker proxy subnet conflicts with your network, set `CLIPPED_PROXY_SUBNET`, `CLIPPED_PROXY_POOL`, and `CLIPPED_PROXY_IP` together. Choose a free subnet and keep the proxy IP inside that subnet and outside the dynamic address pool. The app trusts that specific proxy address.

## Test before moving traffic

Run `npm run test:production` from a development checkout with Docker running and a Playwright-compatible Chromium browser installed. It uses temporary Compose volumes and binds ports 3303 and 3304 to loopback. It verifies HTTPS, setup, upload, anonymous playback, byte ranges, backup, database and media restore, and persistence after restart. The test uses Caddy's local certificate issuer.
