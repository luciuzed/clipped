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

The [self-hosting stack](./compose.yml) runs Clipped and PostgreSQL. Clipped serves the web app and API on one HTTP port, `3000` by default. The [Docker Hub image](https://hub.docker.com/r/luciuzed/clipped/tags) includes FFmpeg and was tested on `linux/amd64`.

### Deploy with Portainer

1. Open **Stacks → Add stack**, name it `clipped`, and paste [`compose.yml`](./compose.yml) into the Web editor.
2. Set `PUBLIC_URL` to your LAN address, for example `http://192.168.18.100:3000`. Generate three separate values with `openssl rand -hex 32` for `POSTGRES_ADMIN_PASSWORD`, `CLIPPED_DB_PASSWORD`, and `SESSION_SECRET`. Set `CLIPPED_PORT` if port `3000` is already in use, and use the same port in the LAN URL.
3. Deploy the stack. Open the `app` container logs, follow the latest **First-run setup** link, and create the administrator. Keep the setup link private.

### Publish with Cloudflare Tunnel

1. In **Networking → Tunnels**, select your existing tunnel and choose **Routes → Add route → Published application**.
2. Choose your public hostname, such as `clips.example.com`. For **Service URL**, use the server’s HTTP LAN address and port, such as `http://192.168.18.100:3000`. Cloudflare provides HTTPS for the public hostname. [Cloudflare Tunnel setup](https://developers.cloudflare.com/tunnel/get-started/#publish-an-application)
3. Open `https://clips.example.com`. Set **Settings → Public URL** to that HTTPS origin, select **Check domain**, and save. Also set `PUBLIC_URL` to the HTTPS origin in your deployment settings. Clipped uses the saved URL for share links, and the LAN address still works. If you deploy with the public URL before adding the route, you can run first-time setup over LAN by replacing the address portion of the setup link and keeping its path and token.
4. Test an **Anyone with the link** clip in a signed-out browser. If you want anonymous viewers, leave this hostname outside any Cloudflare Access login policy. Cloudflare’s public video delivery terms apply to playback through a published route. [Cloudflare video delivery policy](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/delivering-videos-with-cloudflare/)

<details open>
<summary><strong>Pull and run Clipped</strong></summary>

1. On a Linux host, install Docker Engine with Docker Compose v2.24.4 or later.

2. Download [`compose.yml`](./compose.yml) and [`.env.production.example`](./.env.production.example) into the same folder. From that folder, create your production settings file.

   ```sh
   umask 077
   cp .env.production.example .env.production
   ```

3. Edit `.env.production` using the same settings as the Portainer instructions above.

4. Pull the images, start the stack, and check the app logs.

   ```sh
   docker compose --env-file .env.production pull
   docker compose --env-file .env.production up -d --wait
   docker compose --env-file .env.production logs app
   ```

5. Open the newest **First-run setup** link from the logs and create the administrator. Keep the link private.

</details>

<details>
<summary><strong>Update, back up, or restore</strong></summary>

**Update.** Wait for uploads and renders to finish and take a backup. Set `CLIPPED_IMAGE` to the release tag you want and rerun the pull and start commands. Clipped applies database migrations at startup. To stop without removing volumes, use `docker compose --env-file .env.production stop`.

**Upgrade the older Caddy stack.** Keep the same stack name, secrets, and `postgres` and `media` volumes. Replace its Compose file, put your full LAN or public origin in `PUBLIC_URL`, and use an image built with support for this stack. In Portainer, enable **Prune services** when updating to remove the old Caddy container. With the CLI, add `--remove-orphans` to `up`. Update your Tunnel route’s Service URL to `http://<server-ip>:3000` or your chosen host port.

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

**Existing PostgreSQL or proxy.** When running the image with your own database, set `DATABASE_URL`, `PUBLIC_URL`, and `SESSION_SECRET`, and mount persistent storage at `/data`. The PostgreSQL account must own the Clipped database. If you use a reverse proxy, preserve the public Host header, allow requests of at least 50 MiB for uploads, and pass through HEAD and Range requests for public media.

**Build from source.** In a source checkout, set `CLIPPED_IMAGE=clipped:local` in `.env.production` and run the following commands.

```sh
docker build -t clipped:local .
docker compose --env-file .env.production up -d --wait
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

## Development and publishing

- [`docker-compose.dev.yml`](./docker-compose.dev.yml) runs the development workspace. [`compose.yml`](./compose.yml) installs the packaged app. Compose overrides under `tests/` are used by the automated checks.
- [Local development and tests](./run.md)
- [Publish a Docker Hub image and GitHub release](./publish.md)

Clipped bundles [DINish](./frontend/public/OFL-DINish.txt) and [Lucide icons](./frontend/public/LUCIDE-LICENSE.txt) under their respective licenses. The screenshots show the [MDN sample video](https://interactive-examples.mdn.mozilla.net/pages/tabbed/video.html).
