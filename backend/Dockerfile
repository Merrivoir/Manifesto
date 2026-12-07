FROM node:20-slim AS builder

WORKDIR /app
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
COPY prisma ./prisma/
RUN npm install

COPY . .
RUN npx prisma generate
RUN npm run build
RUN node -e "const fs=require('fs'); if(!fs.statSync('dist/apps/web-api.js').size) throw new Error('Missing dist/apps/web-api.js');"

FROM node:20-slim

WORKDIR /app
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm install --omit=dev
RUN npm install prisma@5.7.0

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/scripts/create-web-admin.js ./scripts/create-web-admin.js

RUN npx prisma generate
RUN node --check dist/apps/web-api.js

EXPOSE 3000
CMD ["node", "dist/apps/web-api.js"]
