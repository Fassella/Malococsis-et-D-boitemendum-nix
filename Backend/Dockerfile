FROM node:22-slim

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    NODE_OPTIONS=--max-old-space-size=192

COPY package.json package-lock.json ./
RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*
RUN npm ci --omit=dev

COPY server.js instrument.js auth.js spots.js sessions.js tokens.js slot.js pachinko.js rounds.js blackjack.js crossing.js crash.js duckrace.js clams.js audience.js ranked.js stats.js bets.js rgpd.js captcha.js maze.js swagger.js metrics.js openapi.json ./
COPY db ./db
COPY services ./services

RUN mkdir -p /app/data && chown -R node:node /app

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
