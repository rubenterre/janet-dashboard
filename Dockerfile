FROM node:24-alpine

ENV NODE_ENV=production
WORKDIR /app

# Sin dependencias npm: solo se copia el código.
COPY package.json server.js config.json ./
COPY lib ./lib
COPY data ./data
COPY public ./public

USER node
EXPOSE 8080

HEALTHCHECK --interval=60s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/health || exit 1

CMD ["node", "server.js"]
