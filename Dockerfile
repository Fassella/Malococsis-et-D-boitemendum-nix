# Front SurfWatch : fichiers statiques servis par nginx, /api relayé vers le back.
FROM nginx:1.27-alpine

ENV API_TARGET=https://malococsis-backend.vercel.app \
    API_HOST=malococsis-backend.vercel.app

COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY docker/default.conf.template /etc/nginx/templates/default.conf.template
COPY public/ /usr/share/nginx/html/

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1
