import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Id, OneOf } from 'src/common/dto/fields';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { RecordDocumentsService } from './record-documents.service';
import { DOCUMENT_KINDS } from './record-print';
import type { DocumentKind } from './record-print';

export class DocumentQueryDto {
  @OneOf(DOCUMENT_KINDS)
  kind: DocumentKind;

  @Id({ optional: true, description: 'An older version of the prescription' })
  prescriptionId?: string;

  @OneOf(['VIEW', 'PRINT'], {
    optional: true,
    description: 'VIEW: only to look at. The log tells them apart',
  })
  purpose?: 'VIEW' | 'PRINT';
}

@ApiTags('Visits')
@ApiBearerAuth('access-token')
@Controller('visits/:id')
export class RecordDocumentsController {
  constructor(private readonly documents: RecordDocumentsService) {}

  @Get('document')
  @RequirePermission('emr.read', 'care.self')
  @ApiOperation({ summary: 'Record, prescription, summary or transfer letter' })
  async print(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: DocumentQueryDto,
    @CurrentUser() user: Express.User,
  ) {
    const html = await this.documents.html(id, query, user);
    return new StreamableFile(Buffer.from(html), {
      type: 'text/html; charset=utf-8',
    });
  }

  @Get('export')
  @RequirePermission('emr.read')
  @ApiOperation({ summary: 'The signed record with its seal, as JSON' })
  export(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.documents.export(id, user);
  }

  @Get('fhir')
  @RequirePermission('emr.read')
  @ApiOperation({ summary: 'The signed record as a FHIR R4 document' })
  async fhir(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    const { name, bundle } = await this.documents.fhir(id, user);
    return new StreamableFile(Buffer.from(JSON.stringify(bundle, null, 2)), {
      type: 'application/fhir+json; charset=utf-8',
      disposition: `attachment; filename="${name}"`,
    });
  }

  @Get('connections')
  @RequirePermission('emr.read')
  @ApiOperation({ summary: 'Signed files, and what other systems have' })
  connections(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.documents.connections(id, user);
  }

  @Get('signed-documents/:documentId')
  @RequirePermission('emr.read')
  @ApiOperation({ summary: 'A PDF with the electronic signature in it' })
  async signedDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @CurrentUser() user: Express.User,
  ) {
    const file = await this.documents.signedDocument(id, documentId, user);
    return new StreamableFile(file.content, {
      type: 'application/pdf',
      disposition: `attachment; filename="${file.name}"`,
    });
  }

  @Get('access-log')
  @RequirePermission('emr.read')
  @ApiOperation({ summary: 'Who opened, printed or changed this record' })
  log(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.documents.log(id, user);
  }
}
