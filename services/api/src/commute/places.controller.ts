import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { savedPlaceSchema, savedPlaceUpdateSchema, type SavedPlaceInput, type SavedPlaceUpdate } from '@rydo/shared';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { AuditService } from '../audit/audit.service';
import { OrgScoped } from '../tenancy/decorators';
import { PlacesService } from './places.service';

/** Saved addresses for the mobile app: list, add, edit, delete, make default (one default home and office). */
@Controller('me/places')
@OrgScoped()
export class PlacesController {
  constructor(
    private readonly places: PlacesService,
    private readonly audit: AuditService,
  ) {}

  /** Kept in the employee's history: which saved place changed (its kind and name, never the address or position). */
  private note(auth: AuthContext, org: OrgContext, action: string, id: string, after?: object) {
    return this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action, entityType: 'saved_place', entityId: id, after });
  }

  @Get()
  async list(@Org() org: OrgContext) {
    return { data: await this.places.list(org) };
  }

  @Post()
  @HttpCode(200)
  async create(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(savedPlaceSchema)) b: SavedPlaceInput) {
    const data = await this.places.create(org, b);
    await this.note(auth, org, 'PLACE_SAVED', (data as { id?: string }).id ?? 'new', { kind: b.label, name: b.name, isDefault: !!b.isDefault });
    return { data };
  }

  @Patch(':id')
  async update(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(savedPlaceUpdateSchema)) b: SavedPlaceUpdate) {
    const data = await this.places.update(org, id, b);
    await this.note(auth, org, 'PLACE_UPDATED', id, { ...(b.name ? { name: b.name } : {}), addressChanged: b.address !== undefined || b.lat !== undefined });
    return { data };
  }

  @Post(':id/default')
  @HttpCode(200)
  async makeDefault(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const data = await this.places.setDefault(org, id);
    await this.note(auth, org, 'PLACE_DEFAULT_CHANGED', id);
    return { data };
  }

  @Delete(':id')
  async remove(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const data = await this.places.remove(org, id);
    await this.note(auth, org, 'PLACE_DELETED', id);
    return { data };
  }
}
