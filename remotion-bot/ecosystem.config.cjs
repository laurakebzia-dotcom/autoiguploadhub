module.exports = {
  apps: [
    {
      name: 'remotion-telegram-bot',
      script: 'bot.mjs',
      cwd: '/opt/remotion-telegram-bot',
      autorestart: true,
      max_memory_restart: '1800M',
      restart_delay: 5000,
    },
  ],
};
