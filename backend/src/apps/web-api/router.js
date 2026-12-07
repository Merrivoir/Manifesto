const express = require('express');
const aiRoutes = require('../../domains/web/classification/ai.routes');
const authRoutes = require('../../domains/web/auth/auth.routes');
const certificateRoutes = require('../../domains/web/certificates/certs.routes');
const referenceDataRoutes = require('../../domains/web/reference-data/database.routes');
const userRoutes = require('../../domains/web/users/user.routes');
const requestRoutes = require('../../domains/web/requests/requests.routes');
const itemRoutes = require('../../domains/web/requests/items.routes');
const settingsRoutes = require('../../domains/web/settings/settings.routes');

const router = express.Router();
router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/requests', requestRoutes);
router.use('/items', itemRoutes);
router.use('/certificates', certificateRoutes);
router.use('/reference-data', referenceDataRoutes);
router.use('/settings', settingsRoutes);
router.use('/ai', aiRoutes);

module.exports = router;
