import { Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { clientSchema, communicationSchema, contactSchema, noteSchema } from '@ap/shared';
import type { z } from 'zod';
import { AuthUser, Me, Require } from '../../core/auth.js';
import { ZBody, ZQuery } from '../../core/http.js';
import { clientQuery, ClientsService } from './clients.service.js';

const Id = () => Param('id', ParseUUIDPipe);

@ApiTags('Clients') @ApiBearerAuth()
@Controller('clients')
export class ClientsController {
  constructor(private readonly s: ClientsService) {}
  @Get() @Require('clients.read') list(@Me() u: AuthUser, @ZQuery(clientQuery) q: z.output<typeof clientQuery>) { return this.s.list(u, q); }
  @Get('options') @Require('clients.read') options(@Me() u: AuthUser) { return this.s.options(u); }
  @Post() @Require('clients.write') create(@Me() u: AuthUser, @ZBody(clientSchema) b: z.output<typeof clientSchema>) { return this.s.create(u, b); }
  @Get(':id') @Require('clients.read') get(@Me() u: AuthUser, @Id() id: string) { return this.s.get(u, id); }
  @Put(':id') @Require('clients.write') update(@Me() u: AuthUser, @Id() id: string, @ZBody(clientSchema) b: z.output<typeof clientSchema>) { return this.s.update(u, id, b); }
  @Post(':id/archive') @HttpCode(200) @Require('clients.archive') archive(@Me() u: AuthUser, @Id() id: string) { return this.s.archive(u, id, true); }
  @Post(':id/restore') @HttpCode(200) @Require('clients.archive') restore(@Me() u: AuthUser, @Id() id: string) { return this.s.archive(u, id, false); }
  @Post(':id/contacts') @Require('clients.write') addContact(@Me() u: AuthUser, @Id() id: string, @ZBody(contactSchema) b: z.output<typeof contactSchema>) { return this.s.saveContact(u, id, b); }
  @Put(':id/contacts/:contactId') @Require('clients.write') editContact(@Me() u: AuthUser, @Id() id: string, @Param('contactId', ParseUUIDPipe) c: string, @ZBody(contactSchema) b: z.output<typeof contactSchema>) { return this.s.saveContact(u, id, b, c); }
  @Delete(':id/contacts/:contactId') @Require('clients.write') delContact(@Me() u: AuthUser, @Id() id: string, @Param('contactId', ParseUUIDPipe) c: string) { return this.s.removeContact(u, id, c); }
  @Get(':id/communications') @Require('clients.read') comms(@Me() u: AuthUser, @Id() id: string) { return this.s.communications(u, id); }
  @Post(':id/communications') @Require('clients.read') addComm(@Me() u: AuthUser, @Id() id: string, @ZBody(communicationSchema) b: z.output<typeof communicationSchema>) { return this.s.addCommunication(u, id, b); }
  @Get(':id/notes') @Require('clients.read') notes(@Me() u: AuthUser, @Id() id: string) { return this.s.notes(u, id); }
  @Post(':id/notes') @Require('clients.read') addNote(@Me() u: AuthUser, @Id() id: string, @ZBody(noteSchema) b: z.output<typeof noteSchema>) { return this.s.addNote(u, id, b.body); }
}
@Module({ controllers: [ClientsController], providers: [ClientsService] })
export class ClientsModule {}
