const path = require('node:path');

const storageRoot = process.env.LOTTERY_STORAGE_ROOT || '/var/lib/loterie';

module.exports = {
  apps: [
    {
      name: 'loterie',
      cwd: __dirname,
      script: path.join(__dirname, 'node_modules', 'next', 'dist', 'bin', 'next'),
      interpreter: process.execPath,
      args: ['start', '--hostname', '127.0.0.1', '--port', process.env.PORT || '8888'],
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      restart_delay: 2000,
      min_uptime: '10s',
      max_restarts: 5,
      kill_timeout: 10000,
      time: true,
      env: {
        NODE_ENV: 'production',
        LOTTERY_DATA_DIR: path.join(storageRoot, 'essai-1'),
        LOTTERY_RESERVATIONS_FILE: process.env.LOTTERY_RESERVATIONS_FILE || path.join(storageRoot, 'reservations.json'),
      },
      env_essai1: {
        LOTTERY_DATA_DIR: path.join(storageRoot, 'essai-1'),
      },
      env_essai2: {
        LOTTERY_DATA_DIR: path.join(storageRoot, 'essai-2'),
      },
      env_essai3: {
        LOTTERY_DATA_DIR: path.join(storageRoot, 'essai-3'),
      },
      env_production: {
        LOTTERY_DATA_DIR: path.join(storageRoot, 'jour-j'),
      },
    },
  ],
};
