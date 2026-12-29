# Local development image, used by ../compose.yaml. Production runs on Vercel.
FROM node:22-slim

# Prisma's query engine needs OpenSSL, which the slim image leaves out.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# The schema comes first: `npm ci` runs `prisma generate` as its postinstall step.
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

COPY . .

EXPOSE 5000
CMD ["sh", "-c", "npx prisma migrate deploy && exec npm run dev"]
