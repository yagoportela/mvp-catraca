FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.build.json vitest.config.mts ./
COPY src ./src
COPY views ./views
COPY migrations ./migrations
COPY tests ./tests

RUN npm run build

EXPOSE 3000

CMD ["node", "dist/index.js"]
