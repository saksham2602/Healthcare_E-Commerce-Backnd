import { OrderStatus } from '@prisma/client';

export const ORDER_FORWARD_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  [OrderStatus.PENDING]: [OrderStatus.ACCEPTED],
  [OrderStatus.ACCEPTED]: [OrderStatus.PROCESSING],
  [OrderStatus.PROCESSING]: [OrderStatus.PACKED],
  [OrderStatus.PACKED]: [OrderStatus.SHIPPED],
  [OrderStatus.SHIPPED]: [OrderStatus.OUT_FOR_DELIVERY],
  [OrderStatus.OUT_FOR_DELIVERY]: [OrderStatus.DELIVERED],
  [OrderStatus.DELIVERED]: [OrderStatus.RETURN_REQUESTED],
  [OrderStatus.CANCELLED]: [],
  [OrderStatus.RETURN_REQUESTED]: [OrderStatus.RETURNED],
  [OrderStatus.RETURNED]: [OrderStatus.REFUNDED],
  [OrderStatus.REFUNDED]: [],
};

const CANCELLABLE_STATUSES = new Set<OrderStatus>([
  OrderStatus.PENDING,
  OrderStatus.ACCEPTED,
  OrderStatus.PROCESSING,
  OrderStatus.PACKED,
]);

export function isForwardTransitionAllowed(current: OrderStatus, next: OrderStatus): boolean {
  return ORDER_FORWARD_TRANSITIONS[current].includes(next);
}

export function canCancelOrder(current: OrderStatus): boolean {
  return CANCELLABLE_STATUSES.has(current);
}

export function canRequestReturn(current: OrderStatus): boolean {
  return current === OrderStatus.DELIVERED;
}

export function canRefundOrder(current: OrderStatus, manualTrigger = false): boolean {
  return current === OrderStatus.RETURNED || manualTrigger;
}

export function isShippingStarted(current: OrderStatus): boolean {
  return (
    current === OrderStatus.SHIPPED ||
    current === OrderStatus.OUT_FOR_DELIVERY ||
    current === OrderStatus.DELIVERED ||
    current === OrderStatus.RETURN_REQUESTED ||
    current === OrderStatus.RETURNED ||
    current === OrderStatus.REFUNDED
  );
}
