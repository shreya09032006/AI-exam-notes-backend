const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { clearAllHistory } = require('../controllers/historyController');

router.delete('/clear-all', protect, clearAllHistory);

module.exports = router;