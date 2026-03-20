const express = require('express');
const dashboardController = require('../controllers/dashboard.controller');

const router = express.Router();

router.get('/dashboard/metrics', dashboardController.metrics);
router.get('/dashboard/charts', dashboardController.charts);

module.exports = router;
