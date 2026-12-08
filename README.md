<p align="center"><img src="frontend/public/mark.svg" width="72" alt=""></p>
<h1 align="center">Clipped</h1>

<p align="center">Upload, edit, and share video clips from your own server.</p>
<p align="center">
  <a href="#install-with-docker-compose">Install</a> ·
  <a href="deploy.md">Self-hosting guide</a> ·
  <a href="#development">Development</a> ·
  <a href="#get-help">Get help</a>
</p>

Clipped stores videos on your server. Organize them into groups, trim or crop them in the browser, and send a watch link. Recipients can watch link-accessible clips without an account.

- Resumable uploads with background conversion and thumbnails
- Private clips, unlisted watch links, and shareable groups
- An editor that keeps the original upload when you save changes
- Preview metadata for Discord when your server is reachable over public HTTPS

## Install with Docker Compose

Use a Linux host with Docker Compose v2.24.4 or later. For internet sharing, point a hostname at the server and make TCP ports 80 and 443 reachable.

1. Open **Releases** on GitHub and download `compose.yml` and `.env.production.example` from the same release. Keep them in one folder and copy the example to `.env.production`.
2. Set `CLIPPED_IMAGE` to the versioned Docker Hub image listed in the release notes and `CLIPPED_DOMAIN` to your hostname. Generate each of the three secrets with a separate `openssl rand -hex 32`.
3. Start the stack. Compose pulls the app, PostgreSQL, and Caddy images automatically when needed.

   ```sh
   docker compose --env-file .env.production up -d --wait
   ```

4. Run `docker compose --env-file .env.production logs app` to find the one-time admin setup link. Keep it private.

The installer needs only those two files. If a release image is unavailable or you want to deploy changes from a source checkout, [build the image locally](./deploy.md#build-from-source).

PostgreSQL stores accounts and clip metadata. A separate volume stores videos. See the [backup and restore instructions](./deploy.md#back-up) before upgrading or moving to another server.

## Guides

| Guide | What it covers |
| --- | --- |
| [Self-hosting](./deploy.md) | Configuration, HTTPS, upgrades, backups, restore, and an existing reverse proxy |
| [Local development](./run.md) | Development setup, app workflows, and tests |
| [Publishing](./publish.md) | Preparing GitHub releases and publishing versioned images to Docker Hub |

## Development

The React frontend lives in `frontend/` and the Fastify API and media worker live in `backend/`. See [run.md](./run.md) for the Docker and native development workflows. Run lint, unit tests, and the build before proposing a change. Changes to uploads, editing, sharing, or installation should also run the corresponding browser suite.

## Get help

Open an issue in this repository. Include the Clipped image tag, Docker Compose version, host architecture, and steps to reproduce. Remove passwords, tokens, and private watch links from logs or screenshots.

## Third-party assets

Clipped bundles [DINish](./frontend/public/OFL-DINish.txt) and [Lucide icons](./frontend/public/LUCIDE-LICENSE.txt) under their respective licenses.
