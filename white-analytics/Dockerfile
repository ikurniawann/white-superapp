# WHITE Analytics (Next.js 16 App Router) — image produksi
# Repo tidak menyediakan Dockerfile; ini ditambahkan untuk deploy agency-system.reddie.id
FROM node:22.23.3-alpine AS deps
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM node:22.23.3-alpine AS build
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# NEXT_PUBLIC_* di-inline saat build (tidak bisa disuntik saat run)
ARG NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
# Tombol quick-login demo di /login dirender hanya bila flag ini "true"
# (src/app/(auth)/login/page.tsx: DEMO_LOGIN). Wajib build-time.
ARG NEXT_PUBLIC_DEMO_LOGIN
ENV NEXT_PUBLIC_DEMO_LOGIN=$NEXT_PUBLIC_DEMO_LOGIN
# Prisma generate tidak butuh koneksi; build dipakai dummy agar tidak gagal bila ada cek awal
ARG DATABASE_URL_BUILD="postgresql://build:build@127.0.0.1:5432/build"
ENV DATABASE_URL=$DATABASE_URL_BUILD
RUN pnpm exec prisma generate && pnpm build

FROM node:22.23.3-alpine AS run
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate \
 && addgroup -S -g 1001 app && adduser -S -u 1001 -G app app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/.next ./.next
COPY --from=build --chown=app:app /app/public ./public
COPY --from=build --chown=app:app /app/package.json ./package.json
COPY --from=build --chown=app:app /app/next.config.ts ./next.config.ts
COPY --from=build --chown=app:app /app/tsconfig.json ./tsconfig.json
COPY --from=build --chown=app:app /app/prisma.config.ts ./prisma.config.ts
COPY --from=build --chown=app:app /app/prisma ./prisma
COPY --from=build --chown=app:app /app/src/generated ./src/generated
RUN mkdir -p /uploads && chown app:app /uploads
USER app
EXPOSE 3000
CMD ["pnpm", "exec", "next", "start", "-p", "3000", "-H", "0.0.0.0"]
