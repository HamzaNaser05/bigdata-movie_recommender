let socket = null;
let reconnectTimer = null;
let connected = false;

const subscribers = new Set();

function notify(message) {
    for (const subscriber of subscribers) {
        subscriber(message);
    }
}

function connect() {
    if (socket || subscribers.size === 0) return;

    const protocol =
        window.location.protocol === 'https:' ? 'wss:' : 'ws:';

    socket = new WebSocket(
        `${protocol}//${window.location.host}/ws`
    );

    socket.onopen = () => {
        connected = true;
        notify({ type: 'connected' });
    };

    socket.onmessage = (event) => {
        try {
            const message = JSON.parse(event.data);

            if (message.type === 'live-update') {
                notify(message);
            }
        } catch {
            // Ignore invalid messages.
        }
    };

    socket.onerror = () => {
        socket?.close();
    };

    socket.onclose = () => {
        socket = null;
        connected = false;

        notify({ type: 'disconnected' });

        if (subscribers.size > 0) {
            reconnectTimer = setTimeout(connect, 3000);
        }
    };
}

export function subscribeLiveUpdates(callback) {
    subscribers.add(callback);

    if (connected) {
        callback({ type: 'connected' });
    }

    connect();

    return () => {
        subscribers.delete(callback);

        if (subscribers.size === 0) {
            clearTimeout(reconnectTimer);

            if (socket) {
                const current = socket;

                current.onopen = null;
                current.onmessage = null;
                current.onerror = null;
                current.onclose = null;

                socket = null;
                connected = false;

                current.close();
            }
        }
    };
}