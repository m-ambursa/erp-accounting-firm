import { Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { decisionSchema, documentSchema, documentUpdateSchema, folderSchema } from '@ap/shared';
import { z } from 'zod';
import { AuthUser, Me, Require } from '../../core/auth.js';
import { env } from '../../core/env.js';
import { invalid, ZBody, ZQuery } from '../../core/http.js';
import { documentQuery, DocumentsService, folderQuery } from './documents.service.js';

const Id = () => Param('id', ParseUUIDPipe);
const upload = () => UseInterceptors(FileInterceptor('file', { limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 } }));
const need = (f?: Express.Multer.File) => { if (!f) throw invalid('Choose a file to upload.'); return f; };
const fileQuery = z.object({ version: z.coerce.number().int().positive().optional(), preview: z.enum(['true']).optional() });

@ApiTags('Documents') @ApiBearerAuth()
@Controller()
export class DocumentsController {
  constructor(private readonly s: DocumentsService) {}
  @Get('documents') @Require('documents.read') list(@Me() u: AuthUser, @ZQuery(documentQuery) q: z.output<typeof documentQuery>) { return this.s.list(u, q); }
  @Post('documents') @Require('documents.write') @ApiConsumes('multipart/form-data') @upload() create(@Me() u: AuthUser, @ZBody(documentSchema) b: z.output<typeof documentSchema>, @UploadedFile() f?: Express.Multer.File) { return this.s.upload(u, b, need(f)); }
  @Get('documents/:id') @Require('documents.read') get(@Me() u: AuthUser, @Id() id: string) { return this.s.get(u, id); }
  @Patch('documents/:id') @Require('documents.write') update(@Me() u: AuthUser, @Id() id: string, @ZBody(documentUpdateSchema) b: z.output<typeof documentUpdateSchema>) { return this.s.update(u, id, b); }
  @Delete('documents/:id') @Require('documents.write') remove(@Me() u: AuthUser, @Id() id: string) { return this.s.remove(u, id); }
  @Post('documents/:id/versions') @Require('documents.write') @ApiConsumes('multipart/form-data') @upload() version(@Me() u: AuthUser, @Id() id: string, @UploadedFile() f?: Express.Multer.File) { return this.s.addVersion(u, id, need(f)); }
  @Get('documents/:id/file') @Require('documents.read') file(@Me() u: AuthUser, @Id() id: string, @ZQuery(fileQuery) q: z.output<typeof fileQuery>) { return this.s.download(u, id, q.version, q.preview === 'true'); }
  @Post('documents/:id/submit') @HttpCode(200) @Require('documents.write') submit(@Me() u: AuthUser, @Id() id: string) { return this.s.submit(u, id); }
  @Post('documents/:id/decide') @HttpCode(200) @Require('documents.approve') decide(@Me() u: AuthUser, @Id() id: string, @ZBody(decisionSchema) b: z.output<typeof decisionSchema>) { return this.s.decide(u, id, b); }
  @Get('folders') @Require('documents.read') folders(@Me() u: AuthUser, @ZQuery(folderQuery) q: z.output<typeof folderQuery>) { return this.s.folders(u, q); }
  @Post('folders') @Require('documents.write') addFolder(@Me() u: AuthUser, @ZBody(folderSchema) b: z.output<typeof folderSchema>) { return this.s.createFolder(u, b); }
  @Delete('folders/:id') @Require('documents.write') delFolder(@Me() u: AuthUser, @Id() id: string) { return this.s.removeFolder(u, id); }
}
@Module({ controllers: [DocumentsController], providers: [DocumentsService] })
export class DocumentsModule {}
