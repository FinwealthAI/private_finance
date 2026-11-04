FROM node:22-alpine
WORKDIR /app
COPY index.html style.css script.js server.js health.js invest.js db.js topup.js bills.js provision.js insurance.js card.js auth.js capital.js contribution.js subaccount.js budget.js login.html health-config.json category-taxonomy.json ./
COPY manifest.webmanifest ./
COPY vendor ./vendor
COPY icons ./icons
RUN node --check server.js && node --check health.js && node --check invest.js && node --check db.js && node --check topup.js && node --check bills.js && node --check provision.js && node --check insurance.js && node --check card.js && node --check auth.js && node --check capital.js && node --check contribution.js && node --check subaccount.js && node --check budget.js && node --check script.js
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["node", "server.js"]
