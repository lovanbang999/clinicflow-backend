import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { InvoiceStatus, InvoiceType } from '@prisma/client';
import { Response } from 'express';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { BillingWorkspaceService } from 'src/modules/billing/services/billing-workspace.service';
import { InvoiceExportService } from 'src/modules/billing/services/invoice-export.service';
import { BillingService } from './billing.service';
import {
  AddInvoiceItemDto,
  ConfirmPaymentDto,
  CreateInvoiceDto,
} from './dto/billing.dto';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('billing')
@Controller('billing')
@ApiBearerAuth('JWT-auth')
export class BillingController {
  constructor(
    private readonly billingService: BillingService,
    private readonly billingWorkspaceService: BillingWorkspaceService,
    private readonly invoiceExportService: InvoiceExportService,
  ) {}

  @Get('workspace-kpis')
  @RequirePermission('invoice.read')
  @ResponseMessage(
    MessageCodes.BILLING_KPIS_RETRIEVED,
    'Workspace KPIs retrieved successfully',
  )
  @ApiOperation({
    summary: "Get today's financial KPIs for receptionist workspace",
  })
  getWorkspaceKpis() {
    return this.billingWorkspaceService.getWorkspaceKpis();
  }

  @Get('workspace-queue')
  @RequirePermission('invoice.read')
  @ResponseMessage(
    MessageCodes.BILLING_QUEUE_RETRIEVED,
    'Workspace queue retrieved successfully',
  )
  @ApiOperation({ summary: 'Get patient billing queue for workspace' })
  @ApiQuery({ name: 'search', required: false })
  getWorkspaceQueue(@Query('search') search?: string) {
    return this.billingWorkspaceService.getWorkspaceQueue({ search });
  }

  // Invoice CRUD

  @Post('invoices')
  @RequirePermission('invoice.edit')
  @ResponseMessage(MessageCodes.INVOICE_CREATED, 'Invoice created successfully')
  @ApiOperation({
    summary:
      'Create DRAFT invoice for a booking (Phương án B: nhiều invoice/booking)',
  })
  createInvoice(
    @Body() dto: CreateInvoiceDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.billingService.createInvoice(dto, userId);
  }

  @Delete('invoices/:id')
  @RequirePermission('invoice.edit')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(MessageCodes.INVOICE_DELETED, 'Invoice deleted successfully')
  @ApiOperation({ summary: 'Delete a DRAFT invoice' })
  deleteInvoice(@Param('id', ParseUUIDPipe) id: string) {
    return this.billingService.deleteInvoice(id);
  }

  @Get('invoices')
  @RequirePermission('invoice.read')
  @ResponseMessage(
    MessageCodes.INVOICES_RETRIEVED,
    'Invoices list retrieved successfully',
  )
  @ApiOperation({ summary: 'List invoices with optional filters' })
  @ApiQuery({ name: 'status', required: false, enum: InvoiceStatus })
  @ApiQuery({ name: 'invoiceType', required: false, enum: InvoiceType })
  @ApiQuery({ name: 'patientProfileId', required: false })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  listInvoices(
    @Query('status') status?: InvoiceStatus,
    @Query('invoiceType') invoiceType?: InvoiceType,
    @Query('patientProfileId') patientProfileId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.billingService.listInvoices({
      status,
      invoiceType,
      patientProfileId,
      startDate,
      endDate,
      search,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 20,
    });
  }

  @Get('invoices/booking/:bookingId')
  @RequirePermission('invoice.read', 'care.self')
  @ResponseMessage(
    MessageCodes.INVOICES_RETRIEVED,
    'Booking invoices list retrieved successfully',
  )
  @ApiOperation({
    summary: 'List all invoices for a booking (Phương án B: returns array)',
  })
  listInvoicesByBooking(
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.billingService.listInvoicesByBooking(bookingId, user);
  }

  @Get('invoices/booking/:bookingId/pending-labs')
  @RequirePermission('invoice.edit')
  @ResponseMessage(
    MessageCodes.PENDING_LAB_ORDERS_FOR_BILLING_RETRIEVED,
    'Pending lab orders retrieved successfully',
  )
  @ApiOperation({
    summary:
      'Get PENDING lab orders for a booking not yet added to any invoice — for billing alert',
  })
  getPendingLabOrdersForBilling(
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
  ) {
    return this.billingService.getPendingLabOrdersForBilling(bookingId);
  }

  @Get('bookings/:bookingId/medicines')
  @RequirePermission('invoice.edit')
  @ResponseMessage(
    MessageCodes.MEDICINES_TO_BILL_RETRIEVED,
    'Prescribed medicines retrieved successfully',
  )
  @ApiOperation({
    summary: 'Names, quantities and prices of the prescribed medicines to bill',
  })
  getMedicinesToBill(@Param('bookingId', ParseUUIDPipe) bookingId: string) {
    return this.billingService.getMedicinesToBill(bookingId);
  }

  @Get('invoices/export')
  @RequirePermission('invoice.read')
  @ApiOperation({ summary: 'Export invoices as CSV' })
  @ApiQuery({ name: 'status', required: false, enum: InvoiceStatus })
  @ApiQuery({ name: 'invoiceType', required: false, enum: InvoiceType })
  @ApiQuery({ name: 'patientProfileId', required: false })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'search', required: false })
  async exportInvoices(
    @Res() res: Response,
    @Query('status') status?: InvoiceStatus,
    @Query('invoiceType') invoiceType?: InvoiceType,
    @Query('patientProfileId') patientProfileId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('search') search?: string,
  ) {
    const csvContent = await this.invoiceExportService.exportInvoicesToCsv({
      status,
      invoiceType,
      patientProfileId,
      startDate,
      endDate,
      search,
    });

    const filename = `invoices_${new Date().toISOString().split('T')[0]}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
    res.write('\ufeff');
    res.write(csvContent);
    res.end();
  }

  @Get('invoices/:id')
  @RequirePermission('invoice.read', 'care.self')
  @ResponseMessage(
    MessageCodes.INVOICE_RETRIEVED,
    'Invoice retrieved successfully',
  )
  @ApiOperation({ summary: 'Get invoice by invoice ID' })
  getInvoice(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.billingService.getInvoiceById(id, user);
  }

  // Invoice Items

  @Post('invoices/:id/items')
  @RequirePermission('invoice.edit')
  @ResponseMessage(
    MessageCodes.INVOICE_ITEM_ADDED,
    'Item added to invoice successfully',
  )
  @ApiOperation({ summary: 'Add extra line item to a DRAFT invoice' })
  addItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddInvoiceItemDto,
  ) {
    return this.billingService.addInvoiceItem(id, dto);
  }

  @Delete('invoices/:id/items/:itemId')
  @RequirePermission('invoice.edit')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(
    MessageCodes.INVOICE_ITEM_REMOVED,
    'Item removed from invoice successfully',
  )
  @ApiOperation({ summary: 'Remove a line item from a DRAFT invoice' })
  removeItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.billingService.removeInvoiceItem(id, itemId);
  }

  // Payment

  @Post('invoices/:id/payments')
  @RequirePermission('payment.collect')
  @ResponseMessage(MessageCodes.PAYMENT_ADDED, 'Payment processed successfully')
  @ApiOperation({
    summary: 'Add payment to invoice. Auto-finalizes (PAID) when total is met.',
  })
  addPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmPaymentDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.billingService.addPayment(id, dto, user.id);
  }

  @Get('my-invoices')
  @RequirePermission('care.self')
  @ResponseMessage(
    MessageCodes.INVOICES_RETRIEVED,
    'Your invoices list retrieved successfully',
  )
  @ApiOperation({ summary: 'List invoices for the logged-in patient' })
  @ApiQuery({ name: 'status', required: false, enum: InvoiceStatus })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  listMyInvoices(
    @CurrentUser() user: { id: string },
    @Query('status') status?: InvoiceStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.billingService.listMyInvoices(user.id, {
      status,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 20,
    });
  }
}
