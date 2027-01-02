import { PerformerType, Prisma } from '@prisma/client';

/**
 * Tests used to have a table of their own, lab_orders. They are service orders
 * done by a technician now, but the screens of before Phase 6 still ask for
 * "lab orders": these functions give them the shape they know.
 */
export const TECHNICIAN_ORDERS = { performerType: PerformerType.TECHNICIAN };

type OrderRow = Prisma.VisitServiceOrderGetPayload<object> & {
  performer?: object | null;
};

export function toLabOrder(order: OrderRow) {
  const {
    serviceName,
    note,
    orderedBy,
    performedBy,
    performer,
    resultText,
    resultFileUrl,
    isAbnormal,
    abnormalNote,
    resultById,
    completedAt,
    ...same
  } = order;
  return {
    ...same,
    testName: serviceName,
    testDescription: note,
    doctorId: orderedBy,
    assignedTechnicianId: performedBy,
    ...(performer !== undefined && { assignedTechnician: performer }),
    result: resultById
      ? {
          id: order.id,
          labOrderId: order.id,
          resultText,
          resultFileUrl,
          isAbnormal,
          abnormalNote,
          recordedBy: resultById,
          resultDate: completedAt ?? order.updatedAt,
        }
      : null,
  };
}

/** Adds `labOrders` to a record and leaves the orders of doctors in `visitServiceOrders`. */
export function withLabOrders<T extends object | null>(record: T): T {
  const orders = (record as { visitServiceOrders?: OrderRow[] } | null)
    ?.visitServiceOrders;
  if (!orders) return record;
  const isLab = (o: OrderRow) => o.performerType === PerformerType.TECHNICIAN;
  return {
    ...record,
    visitServiceOrders: orders.filter((o) => !isLab(o)),
    labOrders: orders.filter(isLab).map(toLabOrder),
  };
}
