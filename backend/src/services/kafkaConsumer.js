const { Kafka, logLevel } = require('kafkajs');

const BUFFER_SIZE = 20;

function createKafkaMonitor({
                                brokers = ['localhost:9094'],
                                topic = 'movie-ratings',
                                groupId = 'movierec-dashboard-monitor',
                            } = {}) {
    const kafka = new Kafka({
        clientId: 'movierec-monitor',
        brokers,
        logLevel: logLevel.WARN,
    });

    const consumer = kafka.consumer({
        groupId,
        allowAutoTopicCreation: false,
    });

    const admin = kafka.admin();

    let events = [];
    let receivedCount = 0;
    let partitions = 0;
    let connected = false;
    let stopped = false;
    let retryTimer;
    let updateTimer;
    let lastMessageAt = null;
    let onUpdate = () => {};

    function snapshot() {
        return {
            topic,
            brokers,
            partitions,
            connected,
            receivedCount,
            lastMessageAt,
            bufferSize: BUFFER_SIZE,
            events: [...events],
        };
    }

    function scheduleUpdate() {
        if (updateTimer || stopped) return;

        updateTimer = setTimeout(() => {
            updateTimer = undefined;
            onUpdate();
        }, 1000);
    }

    consumer.on(consumer.events.GROUP_JOIN, () => {
        connected = true;
        scheduleUpdate();
    });

    consumer.on(consumer.events.DISCONNECT, () => {
        connected = false;
        scheduleUpdate();
    });

    consumer.on(consumer.events.CRASH, ({ payload }) => {
        connected = false;

        console.error(
            '[kafka-monitor] Consumer crashed:',
            payload.error?.message
        );

        scheduleUpdate();

        if (!payload.restart && !stopped) {
            scheduleRetry();
        }
    });

    function scheduleRetry() {
        if (retryTimer || stopped) return;

        retryTimer = setTimeout(() => {
            retryTimer = undefined;
            void start();
        }, 5000);
    }

    async function start() {
        if (stopped) return;

        try {
            await admin.connect();

            try {
                const metadata = await admin.fetchTopicMetadata({
                    topics: [topic],
                });

                partitions = metadata.topics[0]?.partitions.length ?? 0;
            } finally {
                await admin.disconnect();
            }

            await consumer.connect();

            await consumer.subscribe({
                topic,
                fromBeginning: false,
            });

            if (stopped) {
                await consumer.disconnect();
                return;
            }

            await consumer.run({
                eachMessage: async ({ topic, partition, message }) => {
                    if (stopped) return;

                    const raw = message.value?.toString() ?? '';

                    let data = null;

                    try {
                        data = JSON.parse(raw);
                    } catch {
                        // Keep invalid JSON visible as raw input.
                    }

                    lastMessageAt = new Date().toISOString();
                    receivedCount += 1;

                    const event = {
                        topic,
                        partition,
                        offset: message.offset,
                        key: message.key?.toString() ?? null,
                        kafkaTimestamp: message.timestamp,
                        receivedAt: lastMessageAt,
                        raw,
                        data,
                    };

                    events = [event, ...events].slice(0, BUFFER_SIZE);

                    scheduleUpdate();
                },
            });

            console.log(`[kafka-monitor] Watching ${topic}`);
        } catch (err) {
            connected = false;

            console.error('[kafka-monitor]', err.message);

            await Promise.allSettled([
                consumer.disconnect(),
                admin.disconnect(),
            ]);

            scheduleUpdate();
            scheduleRetry();
        }
    }

    async function close() {
        stopped = true;
        connected = false;

        clearTimeout(retryTimer);
        clearTimeout(updateTimer);

        await Promise.allSettled([
            consumer.disconnect(),
            admin.disconnect(),
        ]);
    }

    return {
        snapshot,
        start,
        close,
        setOnUpdate(callback) {
            onUpdate = callback;
        },
    };
}

module.exports = { createKafkaMonitor };