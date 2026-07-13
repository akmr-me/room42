FROM node:22-bookworm-slim AS deps
WORKDIR /app

# mediasoup compiles a native worker binary on install if no prebuilt
# binary matches this platform — needs python3/build tools present.
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci

FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production

# ffmpeg-stream.ts shells out to the `ffmpeg` binary at runtime.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

RUN mkdir -p public

EXPOSE 8000
CMD ["npm", "run", "start"]
