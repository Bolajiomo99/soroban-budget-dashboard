# Hosting your own copy of the dashboard

The dashboard is a static site: `npm run build` writes HTML, CSS, JavaScript and images to `dist/`.
It has no backend and no database. You can serve `dist/` from your own web server or static host,
next to private history files, without Vercel.

This guide covers two ways to serve it: **nginx** and a **static host** (Netlify or Cloudflare
Pages, which both read a `_headers` file). Both send the same response headers as the live site
(`vercel.json` and `docker/security-headers.conf`).

## Build the site

Use Node.js 24 (what CI uses):

```bash
npm ci
npm run build
```

The site is now in `dist/`. Build it again after every update (see [Updating](#updating)).

## Response headers

The live site sends these headers on every response except `/embed.html`:

- `Content-Security-Policy`:
  `default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self' https:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

`/embed.html`, the read-only chart page meant for other sites to frame, gets the same headers
without `X-Frame-Options`, and with `frame-ancestors *` in place of `frame-ancestors 'none'`.
Every other path, including `/embed` and `/embedded`, keeps the main headers.

`script-src 'self'` means only scripts from your own site run. `connect-src 'self' https:` lets the
page read histories from the same site and from any public `https://` URL you enter. The page never
sends a token and never reads private data on its own. `style-src 'self'` and `font-src 'self'` need
no exception: the styles and fonts are part of the build.

## What the site requests

The same list as in the **Privacy** panel at the bottom of the page (`/#privacy`). Your host takes
the place of Vercel. `src/requests.test.ts` compares the list with the code and the policy above.

| Host | When | What it can see |
|---|---|---|
| This site (your host) | Every visit: page, scripts, styles, fonts, pictures | IP address, browser, time. For `/embed.html` also the data address and the function, which are in the link. |
| The host in the address you enter | Loading, refreshing or comparing it; for an `index.json` also the histories it lists | IP address, browser, the whole address with any token in it, and your site's address (`Origin`) |
| `api.github.com` | A GitHub repository or `github://` address, and **Load release tags** | IP address, browser, repository, branch and file, and your site's address (`Origin`) |

There is no analytics. Settings, notes and recent addresses stay in the browser's `localStorage`; the
panel lists them and has a button that deletes them. The panel's text names Vercel as the host of the
public copy: change `src/i18n/privacy.ts` if your readers need the policy of your host. The addresses
for shared links and search engines in `index.html` also name the public copy; change them for a
public copy of your own, and leave them for an internal one.

## Option 1: nginx

The repository's `docker/default.conf`, `docker/security-headers.conf` and `docker/embed-headers.conf` are an nginx 1.31
configuration that works as-is inside the project's container. To use your own nginx, copy the
server block below into `/etc/nginx/conf.d/dashboard.conf`. Put the five `add_header` lines
directly in the `server` block, or in a file included there:

```nginx
server {
    listen 8080;
    server_name dashboard.internal;
    server_tokens off;
    root /var/www/budgetgate-dashboard;
    index index.html;

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;

    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self' https:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" always;
    add_header X-Frame-Options "DENY" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;

    location / {
        try_files $uri $uri/ =404;
    }

    # The page for a wrong address, still answered with status 404.
    error_page 404 /404.html;

    location /assets/ {
        expires 1y;
    }

    location = /index.html {
        expires -1;
    }

    # The read-only chart page may be framed by other sites. Its own add_header lines replace
    # the server's, so it sends no X-Frame-Options and allows any frame ancestor.
    location = /embed.html {
        add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self' https:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors *" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "no-referrer" always;
        add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
        try_files $uri =404;
    }

    # Optional: private history files served from the same site.
    location /histories/ {
        alias /srv/budgetgate-histories/;
        autoindex off;
        expires -1;
        # Add your own access control here, for example:
        # auth_basic "Budget Gate histories";
        # auth_basic_user_file /etc/nginx/.htpasswd;
    }
}
```

Important nginx rule: a `location` block that has its own `add_header` drops every `add_header`
inherited from the `server` block. Keep the five headers in the `server` block and add none
inside a `location`, except in `location = /embed.html`, which uses this rule on purpose.

Copy `dist/` to `/var/www/budgetgate-dashboard`, check the config with `nginx -t`, then reload
nginx (`nginx -s reload` or `systemctl reload nginx`). Open `http://dashboard.internal:8080/`.

### Private histories with nginx

1. Put your history files in a folder that nginx can read, such as `/srv/budgetgate-histories/`.
2. Point `location /histories/` at it with `alias` (or mount it read-only in the container at
   `/usr/share/nginx/html/histories`, as the README shows).
3. In the dashboard, enter `/histories/history.json` in **Data source URL**.

The files are on the same origin as the page, so `connect-src 'self'` allows them without any
change to the policy. nginx has no login of its own: protect the folder with `auth_basic`, an IP
allow-list, or a network boundary. The page sends no credentials, so if you put HTTP auth on the
files, your browser will ask for it and send it on the same origin.

## Option 2: static host (Netlify or Cloudflare Pages)

Both hosts serve a folder of files and read a plain `_headers` file next to the site root.

1. Build `dist/` as above.
2. Add a file named `_headers` inside `dist/` with these lines:

   ```text
   /*
     Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self' https:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
     X-Frame-Options: DENY
     X-Content-Type-Options: nosniff
     Referrer-Policy: no-referrer
     Permissions-Policy: camera=(), microphone=(), geolocation=()
   ```

   With these lines `/embed.html` cannot be framed either, so the embeddable chart does not work
   in another site. Allowing it only on that page needs a per-path rule that replaces the two
   framing headers; check how your host combines matching rules before you try, since a header
   added by `/*` and again by `/embed.html` may be sent twice, and the stricter one then wins.

   Both hosts serve `dist/404.html` with status 404 for an unknown address. Do not add a rule that
   sends every address to `index.html`: the site has no other pages that would need it.

3. Deploy `dist/`:
   - **Netlify:** drag the `dist/` folder onto the site's deploy area, or connect the repository
     with build command `npm run build` and publish directory `dist`.
   - **Cloudflare Pages:** connect the repository with framework preset "Vite" (or none),
     build command `npm run build`, output directory `dist`.

Verify with:

```bash
curl -sSI https://your-dashboard.example/ | grep -iE 'content-security-policy|x-frame-options|x-content-type-options|referrer-policy|permissions-policy'
```

### Private histories on a static host

Put the history files in the published folder, for example `dist/histories/history.json` (or a
`static/histories/` folder your framework copies into `dist/`), and enter
`/histories/history.json` as the data source. The file is then served from the same origin, so
`connect-src 'self'` allows it.

A static host has no per-user login by default. Use the host's access control (Netlify password
protection / OAuth or Identity, Cloudflare Access, or a VPN in front of the site) and remember
that any file in the published folder is public unless the host protects it. Never put a token in
the site or in a `VITE_*` variable.

## Changing the allowed data hosts

`connect-src 'self' https:` lets the browser load histories from any `https://` address the reader
enters (for example `raw.githubusercontent.com` for `https://` sources and `api.github.com` for
`github://` sources). Companies that want to limit the dashboard to their own hosts can list them
instead:

```text
connect-src 'self' https://raw.githubusercontent.com https://api.github.com https://histories.internal.example
```

- `'self'` keeps histories served from the same site (`/histories/...`) working.
- `https://raw.githubusercontent.com` and `https://api.github.com` are needed if readers may use
  public GitHub sources.
- Add each internal history host you want to allow; leave out `https:` so nothing else loads.

Change the same value in every place you use it:

- nginx: the `Content-Security-Policy` `add_header` in your server config (and
  `docker/security-headers.conf` if you use the container).
- static host: the `_headers` file.
- Vercel: `vercel.json`.

If you touch `docker/security-headers.conf`, run `npm test -- src/containerHeaders.test.ts`; it
checks that the container and `vercel.json` send the same headers.

## Updating

1. Pull the new version of the repository.
2. Run `npm ci` (locked dependencies) and `npm run build`.
3. Replace the served `dist/` folder (nginx: copy into `/var/www/budgetgate-dashboard`; static
   host: redeploy `dist/`) and reload nginx if you use it.
4. For the container, rebuild and restart it:

   ```bash
   docker build -t budgetgate-dashboard --build-arg BUDGETGATE_COMMIT="$(git rev-parse HEAD)" .
   docker run --rm -p 8080:8080 \
     -v "$PWD/histories:/usr/share/nginx/html/histories:ro" \
     budgetgate-dashboard
   ```

Built files in `/assets/` have content hashes in their names and can be cached for a year;
`index.html` and `/histories/` are revalidated on every load, so a changed history shows after a
refresh.

## Versions checked

- Build: Node.js 24 (`npm ci`, `npm run build`).
- nginx: 1.31 Alpine (`nginxinc/nginx-unprivileged:1.31-alpine`), the image in `Dockerfile`.
- Static host syntax: the Netlify `_headers` file (the same format Cloudflare Pages accepts).

The nginx configuration here matches the files in `docker/`, which CI builds and checks with
`docker/smoke-test.mjs` (page, mounted history and response headers). The `_headers`
file uses the documented Netlify/Cloudflare Pages format; check it on your host
with the `curl` command above after deploying.
