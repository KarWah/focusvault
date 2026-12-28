# FocusVault server image (public/hosted mode). Build: docker build -t focusvault .
# ---- build the UI ----
FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY webpack.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

# ---- runtime: server + built UI only ----
FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    FOCUSVAULT_PUBLIC=1 \
    FOCUSVAULT_HOST=0.0.0.0 \
    FOCUSVAULT_DATA_DIR=/data \
    FOCUSVAULT_TRUST_PROXY="loopback, uniquelocal" \
    PORT=3000 \
    NODE_OPTIONS=--max-old-space-size=192
COPY package.json package-lock.json ./
# ffmpeg-static's install script downloads a static ffmpeg used for thumbnails.
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server ./server
COPY --from=build /app/dist ./dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server/index.js"]
