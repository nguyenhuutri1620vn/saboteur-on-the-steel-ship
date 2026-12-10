# Build context: repository root (see infra/docker-compose.yml). Run `npm run build` in
# client/ first (infra/playtest.sh does). Files are copied in, not bind-mounted, so this
# also works where Docker cannot read the source folder.
FROM nginx:1.27-alpine
COPY infra/web/playtest.conf /etc/nginx/conf.d/default.conf
COPY client/dist/ /usr/share/nginx/html/
