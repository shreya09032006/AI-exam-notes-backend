const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { listCourses, listContent, extractFiles, gather } = require('../controllers/classroomController');

router.post('/courses', protect, listCourses);
router.post('/gather', protect, gather);
router.post('/content', protect, listContent);
router.post('/extract', protect, extractFiles);

module.exports = router;
