import { PerformerType, Prisma } from '@prisma/client';

/**
 * Tests used to have a table of their own, lab_orders. They are service orders
 * done by a technician now, but the screens of before Phase 6 still ask for
 * "lab orders": these functions give them the shape they know.
 */
export const TECHNICIAN_ORDERS = { performerType: PerformerType.TECHNICIAN };
export const DOCTOR_ORDERS = { performerType: PerformerType.DOCTOR };

/** A record with everything the consultation screen shows. */
export const RECORD_INCLUDE = {
  visitServiceOrders: {
    include: { service: true, performer: true },
    orderBy: { createdAt: 'asc' },
  },
  prescription: {
    include: { items: { orderBy: { sortOrder: 'asc' } } },
  },
  booking: {
    include: { doctor: true, patientProfile: true },
  },
} as const satisfies Prisma.MedicalRecordInclude;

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

/** The same for the lines of an invoice. */
export function withLabItems<T extends object | null>(invoice: T): T {
  const items = (
    invoice as { items?: { visitServiceOrder?: OrderRow | null }[] } | null
  )?.items;
  if (!items) return invoice;
  return {
    ...invoice,
    items: items.map((item) => {
      const order = item.visitServiceOrder;
      if (order?.performerType !== PerformerType.TECHNICIAN) return item;
      return {
        ...item,
        labOrderId: order.id,
        labOrder: toLabOrder(order),
        visitServiceOrderId: null,
        visitServiceOrder: null,
      };
    }),
  };
}
