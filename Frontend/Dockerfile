FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
# `npm ci` installs package-lock.json verbatim. With `npm install` the caret
# ranges resolved to newer releases than the lock inside the image, and the
# @tiptap packages landed on mismatched versions: the build died on
# "renderNestedMarkdownContent is not exported from '@tiptap/core'".
RUN npm config set fetch-timeout 600000 \
 && npm config set fetch-retries 10 \
 && npm config set fetch-retry-mintimeout 20000 \
 && npm config set fetch-retry-maxtimeout 600000 \
 && npm ci

COPY . .

ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

# Cible des réécritures /api, /storage et /auth de next.config.mjs. Doit être
# fournie AU BUILD : next build évalue rewrites() et fige les destinations
# dans .next/routes-manifest.json — une variable d'exécution est ignorée
# (vérifié : le manifeste gardait http://127.0.0.1:8000).
ARG BACKEND_PROXY_URL
ENV BACKEND_PROXY_URL=$BACKEND_PROXY_URL

RUN npm run build

EXPOSE 3000

CMD ["npm", "run", "start", "--", "-H", "0.0.0.0"]
