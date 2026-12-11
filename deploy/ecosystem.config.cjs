// PM2 config: keep exactly ONE instance (rate limits and confirm codes live in memory).
module.exports = {
  apps: [{
    name: 'worksapp-ai',
    cwd: __dirname + '/..',
    script: 'src/http.js',
    node_args: '--env-file=.env',
    instances: 1,
    exec_mode: 'fork',
    max_memory_restart: '400M',
    env: { NODE_ENV: 'production' },
  }],
};
