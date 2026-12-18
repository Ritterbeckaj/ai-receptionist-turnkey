# Credential-free demo/service image. Uses only Node builtins and pure modules;
# no npm install is required, so the image builds fast and has a tiny surface.
FROM node:22-alpine

WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
COPY tools/demo-server.mjs ./tools/demo-server.mjs

ENV PORT=8787
EXPOSE 8787
CMD ["node", "tools/demo-server.mjs"]
