FROM node:22-alpine
WORKDIR /app
COPY index.html style.css script.js server.js category-taxonomy.json ./
RUN node --check server.js && node --check script.js
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["node", "server.js"]
