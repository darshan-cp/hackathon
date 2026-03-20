function health(_req, res) {
  res.json({
    success: true,
    data: {
      status: 'ok',
      timestamp: new Date().toISOString(),
      service: 'hackathon-api',
    },
  });
}

module.exports = { health };
