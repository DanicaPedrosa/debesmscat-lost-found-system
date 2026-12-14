FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

COPY . .

ENV NODE_ENV=production
EXPOSE 3000

# Seed demo data on first boot, then start
CMD ["sh", "-c", "node seed.js && node server.js"]
