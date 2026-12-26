// Plans the works of an endless road beside the game (worksJob.ts).

import { planJob } from './worksJob';
import type { WorksJob } from './worksJob';

const port = self as unknown as { onmessage: ((e: MessageEvent<{ key: string; job: WorksJob }>) => void) | null; postMessage(m: unknown): void };
port.onmessage = (e) => port.postMessage({ key: e.data.key, plan: planJob(e.data.job) });
