const { WebSocketServer, WebSocket } = require('ws');

function startLiveUpdates(server, db) {
    const wss = new WebSocketServer({
        server,
        path: '/ws',
    });

    let stream;
    let stopped = false;
    let retryTimer;
    let broadcastTimer;

    function broadcast(message) {
        if (stopped) return;

        const payload = JSON.stringify(message);

        for (const client of wss.clients) {
            if (
                client.readyState === WebSocket.OPEN &&
                client.bufferedAmount < 1024 * 1024
            ) {
                client.send(payload);
            }
        }
    }

    wss.on('connection', (socket) => {
        socket.on('error', () => {});

        socket.isAlive = true;

        socket.on('pong', () => {
            socket.isAlive = true;
        });

        socket.send(JSON.stringify({
            type: 'connected',
        }));

        console.log('[ws] Client connected');
    });

    function scheduleUpdate() {
        if (broadcastTimer || stopped) return;

        broadcastTimer = setTimeout(() => {
            broadcastTimer = undefined;

            broadcast({
                type: 'live-update',
                timestamp: new Date().toISOString(),
            });
        }, 1000);
    }

    function watch() {
        if (stopped) return;

        stream = db.watch([
            {
                $match: {
                    'ns.coll': {
                        $in: ['windowed_stats', 'trending_alerts'],
                    },
                    operationType: {
                        $in: ['insert', 'update', 'replace', 'delete'],
                    },
                },
            },
        ]);

        let restarting = false;

        function restart(err) {
            if (stopped || restarting) return;

            restarting = true;

            console.error(
                '[change-stream] Restarting:',
                err?.message || 'Stream closed'
            );

            stream.close().catch(() => {});

            retryTimer = setTimeout(watch, 3000);
        }

        stream.on('change', scheduleUpdate);
        stream.on('error', restart);
        stream.on('close', () => restart());

        console.log('[change-stream] Watching live collections');
    }

    watch();

    const heartbeat = setInterval(() => {
        for (const socket of wss.clients) {
            if (socket.isAlive === false) {
                socket.terminate();
                continue;
            }

            socket.isAlive = false;
            socket.ping();
        }
    }, 30000);

    return {
        broadcast,

        async close() {
            stopped = true;

            clearInterval(heartbeat);
            clearTimeout(retryTimer);
            clearTimeout(broadcastTimer);

            for (const client of wss.clients) {
                client.terminate();
            }

            await Promise.allSettled([
                stream?.close(),
                new Promise((resolve) => wss.close(resolve)),
            ]);
        },
    };
}

module.exports = { startLiveUpdates };