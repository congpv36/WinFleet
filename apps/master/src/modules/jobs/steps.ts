import { type Params, TASK_CATALOG, splitSecretParams, validateParams } from '@opshub/shared';
import { AppError } from '../../common/app-error.js';

export interface Step {
  type: string;
  params: Params;
}
export type Secrets = Record<string, string>;

const MAX_STEPS = 10;

export const findTask = (type: unknown) => (typeof type === 'string' && Object.hasOwn(TASK_CATALOG, type) ? TASK_CATALOG[type] : null);

export function validateSteps(steps: unknown, { withSecrets }: { withSecrets: boolean }): Step[] {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_STEPS) {
    throw new AppError(400, 'invalid_steps', `Cần 1-${MAX_STEPS} việc`);
  }
  return steps.map((step, i) => {
    const type = step?.type as string;
    const task = findTask(type);
    if (!task) throw new AppError(400, 'invalid_steps', `Việc ${i + 1}: loại tác vụ không được hỗ trợ`);
    const params: Params = { ...(step.params && typeof step.params === 'object' && !Array.isArray(step.params) ? step.params : {}) };
    if (!withSecrets) for (const n of task.secretParams ?? []) params[n] = 'tam-thoi';
    const v = validateParams(type, params);
    if (!v.ok) throw new AppError(400, 'invalid_steps', `Việc ${i + 1} (${task.title}): ${v.error}`);
    return withSecrets ? { type, params: v.params } : { type, params: splitStep({ type, params: v.params }).publicParams };
  });
}

export function splitStep({ type, params }: Step): { publicParams: Params; secrets: Secrets } {
  const { publicParams, secrets } = splitSecretParams(type, params);
  for (const n of Object.keys(secrets)) delete publicParams[n];
  return { publicParams, secrets };
}
