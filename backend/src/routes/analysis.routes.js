const express = require('express');
const callController = require('../controllers/call.controller');

const router = express.Router();

/** GET /api/analysis/:callId — same payload as GET /api/calls/:id/analysis */
router.get('/analysis/:callId', callController.getAnalysis);

module.exports = router;
