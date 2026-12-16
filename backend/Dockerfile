
# Stage 1: Build the application
FROM node:24-bookworm-slim AS build

WORKDIR /app

# Copy package files and Prisma configuration
COPY package*.json ./
COPY prisma ./prisma
COPY prisma7.config.ts ./

# Install dependencies and generate Prisma client
RUN npm ci

# Copy the remaining application source
COPY . .

# Build NestJS
RUN npm run build


# Stage 2: Production image
FROM node:24-bookworm-slim AS production

WORKDIR /app

ENV NODE_ENV=production

# Copy package files and installed dependencies
COPY --from=build /app/package*.json ./
COPY --from=build /app/node_modules ./node_modules

# Remove development dependencies without rerunning install scripts
RUN npm prune --omit=dev --ignore-scripts

# Copy compiled application and generated Prisma client
COPY --from=build /app/dist ./dist


EXPOSE 3000

CMD ["node", "dist/src/main"]
