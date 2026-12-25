FROM node:22-bookworm-slim

RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copier les manifests des workspaces pour exploiter le cache Docker
COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm ci

# Copier les sources puis compiler @wtr-tourney/shared et générer Prisma Client
COPY . .
RUN npm run build:shared && npm run db:generate

EXPOSE 3001 5173

CMD ["sh", "-c", "npm run db:generate && npm run db:push --workspace=@wtr-tourney/server && npm run db:seed && npm run dev"]
