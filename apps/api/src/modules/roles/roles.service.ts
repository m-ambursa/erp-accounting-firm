import { ForbiddenException, Injectable } from '@nestjs/common';
import type { roleSchema } from '@ap/shared';
import type { z } from 'zod';
import { ActivityService } from '../../core/activity.service.js';
import type { AuthUser } from '../../core/auth.js';
import { conflict, invalid } from '../../core/http.js';
import { PrismaService } from '../../core/prisma.service.js';
import { keepAdministrator } from '../users/users.service.js';

type RoleInput = z.output<typeof roleSchema>;

@Injectable()
export class RolesService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  async list() {
    const rows = await this.db.role.findMany({ include: { permissions: { include: { permission: { select: { key: true } } } }, _count: { select: { users: true } } }, orderBy: { name: 'asc' } });
    return rows.map(({ permissions, _count, ...r }) => ({ ...r, userCount: _count.users, permissions: permissions.map((p) => p.permission.key).sort() }));
  }
  private async resolve(keys: string[]) {
    const found = await this.db.permission.findMany({ where: { key: { in: keys } } });
    if (found.length !== new Set(keys).size) throw invalid('One of the permissions does not exist.');
    return found;
  }
  async create(u: AuthUser, b: RoleInput) {
    const perms = await this.resolve(b.permissions);
    const key = b.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const role = await this.db.role.create({ data: { key, name: b.name, description: b.description, permissions: { create: perms.map((p) => ({ permissionId: p.id })) } } });
    await this.activity.log(u, { module: 'admin', action: 'role.create', entityType: 'Role', entityId: role.id, summary: `Created role ${b.name}`, changes: { permissions: { from: '', to: b.permissions.join(', ') } } });
    return role;
  }
  async update(u: AuthUser, id: string, b: RoleInput) {
    const before = await this.db.role.findUniqueOrThrow({ where: { id }, include: { permissions: { include: { permission: true } }, users: { where: { userId: u.id } } } });
    const old = before.permissions.map((p) => p.permission.key);
    const added = b.permissions.filter((k) => !old.includes(k));
    const removed = old.filter((k) => !b.permissions.includes(k));
    if (before.users.length && added.length) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot add permissions to a role you hold. Ask another administrator.' });
    const perms = await this.resolve(b.permissions);
    return this.db.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.rolePermission.createMany({ data: perms.map((p) => ({ roleId: id, permissionId: p.id })) });
      const role = await tx.role.update({ where: { id }, data: { name: b.name, description: b.description } });
      await keepAdministrator(tx);
      await this.activity.log(u, { module: 'admin', action: 'role.update', entityType: 'Role', entityId: id, summary: `Updated role ${b.name}`, changes: { added: { from: '', to: added.join(', ') }, removed: { from: removed.join(', '), to: '' } } }, tx);
      return role;
    });
  }
  async remove(u: AuthUser, id: string) {
    const r = await this.db.role.findUniqueOrThrow({ where: { id }, include: { _count: { select: { users: true } } } });
    if (r.isSystem) throw conflict('Built-in roles cannot be deleted. You can change their permissions.');
    if (r._count.users) throw conflict('Move its users to another role first.');
    await this.db.role.delete({ where: { id } });
    await this.activity.log(u, { module: 'admin', action: 'role.delete', entityType: 'Role', entityId: id, summary: `Deleted role ${r.name}` });
  }
}
