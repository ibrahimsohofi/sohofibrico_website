# SOHOFIBRICO storefront API — container image for any Node host (Railway, Fly, Render, VPS…).
# Build from the backend/ directory:  docker build -t sohofi-api ./backend
# Run:                                docker run --env-file backend/.env -p 5001:5001 sohofi-api
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

# Dependencies first so code changes do not reinstall them.
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

# The API, its scripts (staff-user.js, seed-dev.js) and the SQL schema.
COPY . .

# Run as the image's unprivileged user.
USER node

ENV PORT=5001
EXPOSE 5001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5001)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
