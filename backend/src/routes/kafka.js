const express = require('express');

function createKafkaRouter({ kafkaMonitor }) {
    const router = express.Router();

    router.get('/events', (_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Cache', 'BYPASS');

        res.json({
            data: kafkaMonitor.snapshot(),
        });
    });

    return router;
}

module.exports = { createKafkaRouter };