const app = require('../backend/src/app');

// Vercel Serverless Function 入口，与本地 Express 后端共享同一套路由与行情引擎
module.exports = app;
