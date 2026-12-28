FROM node:24-bookworm-slim AS build

RUN corepack enable && corepack prepare pnpm@11.28.5 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY tsconfig.json vite.config.ts index.html eslint.config.js ./
COPY src ./src

RUN pnpm build

FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html/admin
COPY demo /usr/share/nginx/html/demo

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
