import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { regularRideSchema, rideAlertSchema, ridePreferencesSchema, type RegularRideInput, type RideAlertInput, type RidePreferences } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { OrgScoped, RequireFeature } from '../tenancy/decorators';
import { RideAlertsService } from '../commute/ride-alerts.service';
import { RegularRidesService } from './regular-rides.service';

/** RYDO Share extras for employees: ride alerts, regular riders, and comfort preferences. */
@Controller()
@OrgScoped()
@RequireFeature('share')
export class ShareExtrasController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly alerts: RideAlertsService,
    private readonly regular: RegularRidesService,
  ) {}

  // ── Ride alerts ──

  @Get('me/ride-alerts')
  async listAlerts(@Org() org: OrgContext) {
    return { data: await this.alerts.list(org) };
  }

  @Post('me/ride-alerts')
  async createAlert(@Org() org: OrgContext, @Body(new ZodPipe(rideAlertSchema)) b: RideAlertInput) {
    return { data: await this.alerts.create(org, b) };
  }

  @Delete('me/ride-alerts/:id')
  async removeAlert(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.alerts.remove(org, id);
    return { data: { id } };
  }

  // ── Regular riders ──

  @Get('me/regular-rides')
  async listRegular(@Org() org: OrgContext) {
    return { data: await this.regular.list(org) };
  }

  @Post('rides/:rideId/regular')
  async askRegular(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('rideId', ParseUUIDPipe) rideId: string, @Body(new ZodPipe(regularRideSchema)) b: RegularRideInput) {
    return { data: await this.regular.request(org, auth.userId, rideId, b) };
  }

  @Post('regular-rides/:id/accept')
  @HttpCode(200)
  async acceptRegular(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.regular.decide(org.membershipId, auth.userId, id, true) };
  }

  @Post('regular-rides/:id/decline')
  @HttpCode(200)
  async declineRegular(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.regular.decide(org.membershipId, auth.userId, id, false) };
  }

  @Post('regular-rides/:id/stop')
  @HttpCode(200)
  async stopRegular(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.regular.stop(org.membershipId, auth.userId, id) };
  }

  // ── Comfort preferences (the rider's; drivers keep theirs as "ride rules" on the driver profile) ──

  @Get('me/ride-preferences')
  async preferences(@Auth() auth: AuthContext) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { ridePreferences: true } });
    return { data: u.ridePreferences as RidePreferences };
  }

  @Patch('me/ride-preferences')
  async setPreferences(@Auth() auth: AuthContext, @Body(new ZodPipe(ridePreferencesSchema)) b: RidePreferences) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { ridePreferences: true } });
    const next = { ...(u.ridePreferences as RidePreferences), ...b };
    await this.prisma.user.update({ where: { id: auth.userId }, data: { ridePreferences: next as Prisma.InputJsonValue } });
    return { data: next };
  }
}
