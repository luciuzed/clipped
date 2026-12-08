<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/wordmark-dark.svg">
    <img src="frontend/public/wordmark.svg" width="175" alt="Clipped">
  </picture>
</h1>

<p align="center"><em>Upload, edit, and share video clips from your own server.</em></p>

<p align="center">
  <a href="https://hub.docker.com/r/luciuzed/clipped/tags"><img src="https://img.shields.io/badge/Docker_Hub-luciuzed%2Fclipped-2496ED?style=flat-square&amp;logo=docker&amp;logoColor=white" alt="Docker Hub image"></a>
  <a href="#install-with-docker-compose"><img src="https://img.shields.io/badge/Install-Docker_Compose-386BED?style=flat-square" alt="Install with Docker Compose"></a>
  <a href="https://github.com/luciuzed/clipped-bot"><img src="https://img.shields.io/badge/ClippedBot-GitHub-5865F2?style=flat-square&amp;logo=github&amp;logoColor=white" alt="ClippedBot repository on GitHub"></a>
</p>

<p align="center"><img src="docs/images/clipped-overview.jpg" width="1200" alt="Clipped's dark-mode video editor and clip library"></p>

## About Clipped

Clipped is a self-hosted video workspace. Resume interrupted uploads, organize clips into groups, and trim, split, crop, or add audio in the browser. Clipped keeps the original upload. Keep clips private or share a watch link anyone can open without an account.

## Install with Docker Compose

The public [`luciuzed/clipped:latest` image](https://hub.docker.com/r/luciuzed/clipped/tags) contains the app and media tools. The supplied Compose file also runs PostgreSQL and Caddy. The published image was tested on `linux/amd64`.

<details open>
<summary><strong>Pull and run Clipped</strong></summary>

1. On a Linux host, install Docker Engine with Docker Compose v2.24.4 or later. Point a hostname such as `clips.example.com` at the host and open inbound TCP ports 80 and 443 for [Caddy's automatic HTTPS](https://caddyserver.com/docs/automatic-https).

2. Download [`compose.yml`](./compose.yml) and [`.env.production.example`](./.env.production.example) into the same folder. From that folder, create your production settings file.

   ```sh
   umask 077
   cp .env.production.example .env.production
   ```

3. Edit `.env.production`. Set `CLIPPED_DOMAIN` to your hostname without `https://` or a path. Run `openssl rand -hex 32` separately for each of `POSTGRES_ADMIN_PASSWORD`, `CLIPPED_DB_PASSWORD`, and `SESSION_SECRET`. Leave `CLIPPED_IMAGE=luciuzed/clipped:latest` or select a published tag from Docker Hub.

4. Pull the images, start the stack, and check the app logs.

   ```sh
   docker compose --env-file .env.production pull
   docker compose --env-file .env.production up -d --wait
   docker compose --env-file .env.production logs app
   ```

5. Open the newest **First-run setup** link from the logs and create the administrator. Keep the link private. Set **Public URL** to your HTTPS address, then use **Settings → Check domain** to verify it.

</details>

<details>
<summary><strong>Update, back up, or restore</strong></summary>

**Update.** Wait for uploads and renders to finish and take a backup. Set `CLIPPED_IMAGE` to the release tag you want and rerun the pull and start commands. Clipped applies database migrations at startup. To stop without removing volumes, use `docker compose --env-file .env.production stop`.

**Back up.** Run from the install folder. Stop the app while copying PostgreSQL and the media volume so both backups describe the same clips. Keep `.env.production` in protected storage alongside the backup.

```sh
umask 077
backup="backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$backup"
docker compose --env-file .env.production stop app
docker compose --env-file .env.production exec -T db pg_dump -U postgres -d clipped -Fc > "$backup/clipped.dump"
docker compose --env-file .env.production run --rm --no-deps -T --entrypoint tar app -C /data -czf - . > "$backup/media.tar.gz"
docker compose --env-file .env.production start app
```

**Restore.** Use the release that created the backup, empty database and media volumes, and the saved environment settings. Set `backup` to the backup folder.

```sh
docker compose --env-file .env.production pull app
docker compose --env-file .env.production up -d --wait db
docker compose --env-file .env.production exec -T db pg_restore -U postgres -d clipped \
  --no-owner --role=clipped --exit-on-error < "$backup/clipped.dump"
docker compose --env-file .env.production run --rm --no-deps -T --entrypoint tar app \
  -C /data -xzf - < "$backup/media.tar.gz"
docker compose --env-file .env.production up -d --wait
```

</details>

<details>
<summary><strong>Use an existing proxy or build from source</strong></summary>

**Existing proxy.** Run the Clipped image with a persistent volume at `/data` and set `DATABASE_URL`, `PUBLIC_URL`, `SESSION_SECRET`, and `TRUST_PROXY`. The PostgreSQL account must own the Clipped database. Terminate TLS at the proxy, preserve the host and forwarded protocol, and trust the proxy's specific source IP or CIDR. Allow streaming requests of at least 50 MiB for uploads and pass through HEAD and Range requests for public media. Keep the app and database ports private.

**Build from source.** In a source checkout, set `CLIPPED_IMAGE=clipped:local` and use the [build override](./compose.build.yml).

```sh
docker compose --env-file .env.production -f compose.yml -f compose.build.yml up -d --build --wait
```

</details>

## Connect ClippedBot

ClippedBot is a companion Discord project. Its playback probe asks Discord to load a public MP4 in a Media Gallery. The `/clip` slash command is planned. [ClippedBot repository and setup guide](https://github.com/luciuzed/clipped-bot) · [Discord Media Gallery reference](https://docs.discord.com/developers/components/reference#media-gallery)

<details>
<summary><strong>Test a Clipped video in Discord</strong></summary>

1. Create a Discord application and install its bot in a test server. Give it **View Channel**, **Send Messages**, and **Embed Links** in a private test channel. In the ClippedBot checkout, copy `.env.example` to `.env` and set `DISCORD_TOKEN` and `DISCORD_TEST_CHANNEL_ID`. [Discord app setup](https://docs.discord.com/developers/quick-start/getting-started)

2. In Clipped, set a **Ready** clip to **Anyone with the link** and choose **Copy link**. For a link like `https://clips.example.com/v/SLUG`, open `https://clips.example.com/api/watch/SLUG`. Append the returned `videoUrl` path to the HTTPS origin. Check that this direct MP4 URL opens in a signed-out browser.

3. From the ClippedBot checkout with Node.js 24 or later, test with a small clip first. Replace the sample URL with the direct MP4 URL from step 2.

   ```sh
   npm run probe -- 'https://clips.example.com/media/SLUG/video.mp4?v=1'
   ```

   If the probe already runs in Docker, run `node scripts/probe.mjs` with the same URL in its container console.

4. Open the test channel, press **Play**, and check that the video plays inline. Repeat with a larger clip to verify playback for that file. Discord fetches the URL separately from the message.

When the slash command is available, configure the bot's `CLIPPED_URL` with the same public HTTPS origin and pass the **watch link** to `/clip link:<watch URL>`.

</details>

## Built With

### Frontend

![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-087E8B?style=for-the-badge&logo=tailwindcss&logoColor=white)
![React Router](https://img.shields.io/badge/React_Router-CA4245?style=for-the-badge&logo=reactrouter&logoColor=white)

### Backend

![Node.js](https://img.shields.io/badge/Node.js-43853D?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Fastify](https://img.shields.io/badge/Fastify-20232A?style=for-the-badge&logo=fastify&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169A0?style=for-the-badge&logo=postgresql&logoColor=white)
![FFmpeg](https://img.shields.io/badge/FFmpeg-286B24?style=for-the-badge&logo=ffmpeg&logoColor=white)

### Infrastructure

![Docker](https://img.shields.io/badge/Docker-187DC5?style=for-the-badge&logo=docker&logoColor=white)
![Caddy](https://img.shields.io/badge/Caddy-006A70?style=for-the-badge&logo=caddy&logoColor=white)

## Development and publishing

- [Local development and tests](./run.md)
- [Publish a Docker Hub image and GitHub release](./publish.md)

Clipped bundles [DINish](./frontend/public/OFL-DINish.txt) and [Lucide icons](./frontend/public/LUCIDE-LICENSE.txt) under their respective licenses. The screenshots show the [MDN sample video](https://interactive-examples.mdn.mozilla.net/pages/tabbed/video.html).
