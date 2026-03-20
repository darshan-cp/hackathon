const express = require('express');

const router = express.Router();

/** Must be mounted after requireAuth */
router.get('/auth/me', (req, res) => {
  res.json({
    success: true,
    data: {
      user: {
        id: req.user.id,
        email: req.user.email,
        role: req.user.role,
      },
    },
  });
});

module.exports = router;
