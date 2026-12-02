const app = require('./app');

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`[QuantPulse Backend] API server listening on http://localhost:${PORT}`);
  console.log(`[QuantPulse Backend] Health check: http://localhost:${PORT}/api/health`);
});
