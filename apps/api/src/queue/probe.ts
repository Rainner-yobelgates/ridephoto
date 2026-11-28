import { randomUUID } from 'node:crypto';
import { Queue, QueueEvents } from 'bullmq';
import { readRedisConnection } from '../config';
import { probeName, queueName } from './queue';

async function main() {
  const connection = readRedisConnection();
  const queue = new Queue(queueName, { connection: { ...connection, maxRetriesPerRequest: 1 } });
  const events = new QueueEvents(queueName, { connection });
  const reportError = () => console.error('Queue probe connection error.');
  queue.on('error', reportError);
  events.on('error', reportError);
  try {
    await events.waitUntilReady();
    const nonce = randomUUID();
    const job = await queue.add(probeName, { nonce }, {
      attempts: 2,
      backoff: { type: 'fixed', delay: 100 },
      removeOnComplete: 100,
      removeOnFail: 100,
    });
    if (await job.waitUntilFinished(events, 10000) !== nonce) {
      throw new Error('Unexpected worker result');
    }
    console.log('Queue probe completed');
  } finally {
    await Promise.all([events.close(), queue.close()]);
  }
}

const deadline = setTimeout(() => {
  console.error('Queue probe timed out');
  process.exit(1);
}, 15000);

void main().catch(() => {
  console.error('Queue probe failed');
  process.exitCode = 1;
}).finally(() => clearTimeout(deadline));
