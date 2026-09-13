const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { generateNote, listNotes, getNote, deleteNote } = require('../controllers/noteController');

router.post('/generate', protect, generateNote);
router.get('/', protect, listNotes);
router.get('/:id', protect, getNote);
router.delete('/:id', protect, deleteNote);

module.exports = router;
