import { UnrecoverableError, type Job } from 'bullmq';

export const queueName = 'ridephoto-foundation';
export const probeName = 'health-probe';

export function processProbe(job: Pick<Job, 'name' | 'data'>): string {
  if (job.name !== probeName || typeof job.data?.nonce !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(job.data.nonce)) {
    throw new UnrecoverableError('Unsupported foundation job');
  }
  return job.data.nonce;
}
