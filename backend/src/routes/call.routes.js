const express = require('express');
const callController = require('../controllers/call.controller');

const router = express.Router();

router.get('/calls', callController.list);
router.get('/calls/:id/analysis', callController.getAnalysis);
router.post('/calls/:id/reanalyze', callController.reanalyze);
router.delete('/calls/:id', callController.remove);
router.get('/calls/:id', callController.getById);

module.exports = router;
