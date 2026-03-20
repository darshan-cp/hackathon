const {
  getDashboardMetrics,
  getDashboardCharts,
  parseChartDays,
} = require('../services/dashboard.service');
const logger = require('../utils/logger');

async function metrics(_req, res, next) {
  try {
    const data = await getDashboardMetrics();
    res.json({ success: true, data });
  } catch (e) {
    logger.error('dashboard.metrics failed', {
      message: e instanceof Error ? e.message : String(e),
    });
    next(e);
  }
}

async function charts(req, res, next) {
  try {
    const days = parseChartDays(req.query.days);
    const data = await getDashboardCharts({ days });
    res.json({ success: true, data });
  } catch (e) {
    logger.error('dashboard.charts failed', {
      message: e instanceof Error ? e.message : String(e),
    });
    next(e);
  }
}

module.exports = {
  metrics,
  charts,
};
