import { ReturnStatus } from '@prisma/client';

const ALLOWED_RETURN_TRANSITIONS: Record<ReturnStatus, ReturnStatus[]> = {
  REQUESTED: ['UNDER_REVIEW'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED'],
  APPROVED: ['PICKUP_SCHEDULED', 'IN_TRANSIT'],
  REJECTED: [],
  PICKUP_SCHEDULED: ['IN_TRANSIT'],
  IN_TRANSIT: ['RECEIVED'],
  RECEIVED: ['REFUND_INITIATED'],
  REFUND_INITIATED: ['REFUND_COMPLETED'],
  REFUND_COMPLETED: [],
};

export function assertReturnTransition(current: ReturnStatus, next: ReturnStatus) {
  const allowed = ALLOWED_RETURN_TRANSITIONS[current] ?? [];
  if (!allowed.includes(next)) {
    throw new Error(`Invalid return status transition: ${current} -> ${next}`);
  }
}

export function canTransitionReturnStatus(current: ReturnStatus, next: ReturnStatus) {
  const allowed = ALLOWED_RETURN_TRANSITIONS[current] ?? [];
  return allowed.includes(next);
}
