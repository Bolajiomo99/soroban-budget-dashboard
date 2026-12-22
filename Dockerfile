# Self-hosted Budget Gate dashboard: builds the static site, then serves it with nginx as an
# unprivileged user (uid 101) on port 8080. See the README section "Self-hosting with a container".
# Base images are pinned by digest; Dependabot's docker ecosystem can update them.

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
WORKDIR /app
# .npmrc keeps install scripts off, as in CI.
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
# .git is not copied, so the footer's version comes from --build-arg BUDGETGATE_COMMIT=$(git rev-parse HEAD).
ARG BUDGETGATE_COMMIT=
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.31-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e
COPY docker/default.conf /etc/nginx/conf.d/default.conf
COPY docker/security-headers.conf /etc/nginx/security-headers.conf
COPY docker/embed-headers.conf /etc/nginx/embed-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
# The base image already runs as this user; stated here so the image never falls back to root.
USER 101
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
