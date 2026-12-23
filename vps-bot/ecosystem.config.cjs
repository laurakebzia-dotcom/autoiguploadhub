module.exports = {
  apps: [
    {
      name: 'tikgram-pipeline',
      script: 'main.py',
      interpreter: './.venv/bin/python',
      args: '--loop',
      cwd: '/opt/tikgram-bot',
      autorestart: true,
      max_memory_restart: '900M',
      restart_delay: 10000,
    },
    {
      name: 'tikgram-telegram-bot',
      script: 'bot.py',
      interpreter: './.venv/bin/python',
      cwd: '/opt/tikgram-bot',
      autorestart: true,
      max_memory_restart: '900M',
      restart_delay: 5000,
    },
  ],
};
