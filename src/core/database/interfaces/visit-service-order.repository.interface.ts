export const I_VISIT_SERVICE_ORDER_REPOSITORY = 'IVisitServiceOrderRepository';

export interface IVisitServiceOrderRepository {
  // Visit Service Order
  hasAccessToVisitServiceOrder(
    bookingId: string,
    performedByUserId: string,
  ): Promise<boolean>;
}
