// PM2 process configuration for AWS Ubuntu 26.04 + PostgreSQL 18
// Usage: pm2 start deploy/ecosystem.config.cjs --env production && pm2 save
module.exports = {
  apps: [
    {
      name: 'neydhal-web',
      script: './dist-server/server.mjs',
      instances: 1, // Keep single fork mode: in-memory SSE clients, rate limits, & ST Courier refresh timer
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '768M',
      env_production: {
        NODE_ENV: 'production',
        PORT: 3000,
        COOKIE_SAME_SITE: 'lax',
      },
    },
  ],
};
