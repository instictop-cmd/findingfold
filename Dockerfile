FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

WORKDIR /app
# Legacy data paths inside the volume are retained so existing installs keep their database.
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DB_PATH=/var/lib/open-margin/store/open-margin.sqlite

# A fresh named volume copies in this node-owned subdirectory.
RUN install -d -m 0700 -o node -g node /var/lib/open-margin/store
COPY server.mjs auth.mjs research.mjs ./
COPY public/ ./public/
COPY scripts/backup.mjs scripts/reset-password.mjs ./scripts/

USER node
EXPOSE 3000
HEALTHCHECK --interval=20s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.PORT+'/api/health',{signal:AbortSignal.timeout(3000)}).then(async r=>process.exit(r.ok&&(await r.json()).ok===true?0:1)).catch(()=>process.exit(1))"]
CMD ["node","server.mjs"]
