FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY src ./src
COPY scripts ./scripts
RUN mkdir /yedek && chown node /yedek
USER node
EXPOSE 4000
CMD ["node", "src/central/server.js"]
