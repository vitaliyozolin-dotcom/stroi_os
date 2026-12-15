FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build:vps

FROM node:22-alpine AS runtime
ARG BUILD_SHA=unknown
ENV NODE_ENV=production
ENV BUILD_SHA=$BUILD_SHA
LABEL org.opencontainers.image.revision=$BUILD_SHA
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist/client ./dist/client
COPY --from=build /app/server ./server
COPY --from=build /app/src/domain/finance-totals.js ./src/domain/finance-totals.js
COPY --from=build /app/src/domain/project-lifecycle.js ./src/domain/project-lifecycle.js
COPY --from=build /app/src/domain/project-controls.js ./src/domain/project-controls.js
COPY --from=build /app/src/domain/sales-workflow.js ./src/domain/sales-workflow.js
COPY --from=build /app/src/domain/project-naming.js ./src/domain/project-naming.js
COPY --from=build /app/src/domain/project-funding.js ./src/domain/project-funding.js
COPY --from=build /app/src/domain/treasury.js ./src/domain/treasury.js
COPY --from=build /app/src/domain/finance-ledger.js ./src/domain/finance-ledger.js
COPY --from=build /app/src/domain/finance-automation.js ./src/domain/finance-automation.js
COPY --from=build /app/src/domain/finance-portfolio.js ./src/domain/finance-portfolio.js
COPY --from=build /app/src/domain/order-relations.js ./src/domain/order-relations.js
COPY --from=build /app/src/domain/order-object-costs.js ./src/domain/order-object-costs.js
COPY --from=build /app/src/domain/shared-payment.js ./src/domain/shared-payment.js
COPY --from=build /app/src/domain/treasury-planning.js ./src/domain/treasury-planning.js
COPY --from=build /app/src/domain/finance ./src/domain/finance
COPY --from=build /app/src/domain/construction ./src/domain/construction
COPY --from=build /app/src/infrastructure/finance-commitment.js ./src/infrastructure/finance-commitment.js
COPY --from=build /app/src/application/finance-context-commitment.js ./src/application/finance-context-commitment.js
COPY --from=build /app/src/application/tasks-runtime.js ./src/application/tasks-runtime.js
COPY --from=build /app/src/application/module-repository-runtime.js ./src/application/module-repository-runtime.js
COPY --from=build /app/src/application/project-records.js ./src/application/project-records.js
COPY --from=build /app/src/domain/task-mutations.js ./src/domain/task-mutations.js
COPY --from=build /app/src/domain/document-records.js ./src/domain/document-records.js
COPY --from=build /app/sites/worker.js ./sites/worker.js
COPY --from=build /app/sites/access-control.js ./sites/access-control.js
COPY --from=build /app/sites/access ./sites/access
COPY --from=build /app/sites/automations ./sites/automations
COPY --from=build /app/sites/company-os-export.js ./sites/company-os-export.js
COPY --from=build /app/sites/company-os-investor-export.js ./sites/company-os-investor-export.js
COPY --from=build /app/sites/feedback ./sites/feedback
COPY --from=build /app/sites/files ./sites/files
COPY --from=build /app/sites/integrations ./sites/integrations
COPY --from=build /app/sites/leads ./sites/leads
COPY --from=build /app/sites/projects ./sites/projects
COPY --from=build /app/sites/orders ./sites/orders
COPY --from=build /app/sites/routes ./sites/routes
COPY --from=build /app/sites/runtime ./sites/runtime
COPY --from=build /app/sites/telegram ./sites/telegram
USER node
COPY --from=build /app/sites/lib ./sites/lib
EXPOSE 3000
CMD ["node", "server/index.js"]
