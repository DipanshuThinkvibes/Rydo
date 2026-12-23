import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { enterpriseBookingSchema, enterpriseRouteSchema, enterpriseStopSchema, enterpriseVehicleSchema, type EnterpriseBookingInput, type EnterpriseRouteInput, type EnterpriseStopInput, type EnterpriseVehicleInput } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Org, type OrgContext } from '../common/request-context';
import { OrgScoped, RequireFeature } from '../tenancy/decorators';

const today = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);

@Controller('admin/enterprise')
@OrgScoped('ORG_ADMIN', 'OPS_ADMIN', 'HR_ADMIN')
@RequireFeature('enterprise')
export class EnterpriseController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('overview')
  async overview(@Org() org: OrgContext) {
    const date = today();
    const [routes, vehicles, bookings, capacity, members] = await Promise.all([
      this.prisma.enterpriseRoute.count({ where: { organizationId: org.organizationId, active: true } }),
      this.prisma.enterpriseVehicle.groupBy({ by: ['status'], where: { organizationId: org.organizationId }, _count: { _all: true } }),
      this.prisma.enterpriseBooking.count({ where: { organizationId: org.organizationId, travelDate: date, status: { not: 'CANCELLED' } } }),
      this.prisma.enterpriseRoute.aggregate({ where: { organizationId: org.organizationId, active: true }, _sum: { capacity: true } }),
      this.prisma.membership.count({ where: { organizationId: org.organizationId, status: 'ACTIVE' } }),
    ]);
    const ready = vehicles.find((v) => v.status === 'READY')?._count._all ?? 0;
    return { data: { routes, vehicles: { ready, total: vehicles.reduce((n, v) => n + v._count._all, 0), byStatus: vehicles }, bookingsToday: bookings, capacity: capacity._sum.capacity ?? 0, activeEmployees: members } };
  }

  @Get('routes')
  async routes(@Org() org: OrgContext) {
    const rows = await this.prisma.enterpriseRoute.findMany({
      where: { organizationId: org.organizationId },
      include: { vehicle: true, stops: { orderBy: { sequence: 'asc' } }, _count: { select: { bookings: true } } },
      orderBy: [{ active: 'desc' }, { startTime: 'asc' }, { name: 'asc' }],
    });
    return { data: rows, meta: { total: rows.length } };
  }

  @Post('routes')
  async createRoute(@Org() org: OrgContext, @Body(new ZodPipe(enterpriseRouteSchema)) body: EnterpriseRouteInput) {
    if (body.vehicleId && !(await this.prisma.enterpriseVehicle.findFirst({ where: { id: body.vehicleId, organizationId: org.organizationId } }))) throw new AppError('NOT_FOUND', 'Vehicle not found.', 404);
    const row = await this.prisma.enterpriseRoute.create({ data: { ...body, organizationId: org.organizationId, vehicleId: body.vehicleId ?? null } });
    return { data: row };
  }

  @Post('routes/:id/stops')
  async createStop(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) routeId: string, @Body(new ZodPipe(enterpriseStopSchema)) body: EnterpriseStopInput) {
    await this.route(org, routeId);
    const row = await this.prisma.enterpriseRouteStop.create({ data: { ...body, routeId } });
    return { data: row };
  }

  @Patch('routes/:id')
  async patchRoute(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: Partial<EnterpriseRouteInput>) {
    await this.route(org, id);
    const row = await this.prisma.enterpriseRoute.update({ where: { id }, data: { ...body, vehicleId: body.vehicleId ?? undefined } });
    return { data: row };
  }

  @Get('fleet')
  async fleet(@Org() org: OrgContext) {
    const rows = await this.prisma.enterpriseVehicle.findMany({ where: { organizationId: org.organizationId }, include: { _count: { select: { routes: true } } }, orderBy: [{ status: 'asc' }, { name: 'asc' }] });
    return { data: rows };
  }

  @Post('fleet')
  async createVehicle(@Org() org: OrgContext, @Body(new ZodPipe(enterpriseVehicleSchema)) body: EnterpriseVehicleInput) {
    const row = await this.prisma.enterpriseVehicle.create({ data: { ...body, organizationId: org.organizationId, vendor: body.vendor || null, driverName: body.driverName || null, driverPhone: body.driverPhone || null } });
    return { data: row };
  }

  @Patch('fleet/:id')
  async patchVehicle(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: Partial<EnterpriseVehicleInput>) {
    await this.vehicle(org, id);
    const row = await this.prisma.enterpriseVehicle.update({ where: { id }, data: { ...body, vendor: body.vendor === '' ? null : body.vendor, driverName: body.driverName === '' ? null : body.driverName, driverPhone: body.driverPhone === '' ? null : body.driverPhone } });
    return { data: row };
  }

  @Get('bookings')
  async bookings(@Org() org: OrgContext, @Query('date') date?: string) {
    const travelDate = date ? new Date(`${date}T00:00:00.000Z`) : today();
    const rows = await this.prisma.enterpriseBooking.findMany({ where: { organizationId: org.organizationId, travelDate }, include: { route: true, membership: { include: { user: { select: { name: true, email: true } } } } }, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }] });
    return { data: rows, meta: { total: rows.length, date: travelDate.toISOString().slice(0, 10) } };
  }

  @Post('bookings')
  async createBooking(@Org() org: OrgContext, @Body(new ZodPipe(enterpriseBookingSchema)) body: EnterpriseBookingInput) {
    const [member, route] = await Promise.all([this.prisma.membership.findFirst({ where: { id: body.membershipId, organizationId: org.organizationId, status: 'ACTIVE' } }), this.prisma.enterpriseRoute.findFirst({ where: { id: body.routeId, organizationId: org.organizationId, active: true } })]);
    if (!member || !route) throw new AppError('NOT_FOUND', 'Employee or route not found.', 404);
    const travelDate = new Date(`${body.travelDate}T00:00:00.000Z`);
    const booked = await this.prisma.enterpriseBooking.count({ where: { routeId: route.id, travelDate, status: { not: 'CANCELLED' } } });
    if (booked >= route.capacity) throw new AppError('VALIDATION_ERROR', 'This route is full.', 409);
    const row = await this.prisma.enterpriseBooking.create({ data: { organizationId: org.organizationId, membershipId: body.membershipId, routeId: body.routeId, travelDate, notes: body.notes || null, status: 'CONFIRMED' } });
    return { data: row };
  }

  @Patch('bookings/:id/cancel')
  async cancelBooking(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const row = await this.prisma.enterpriseBooking.findFirst({ where: { id, organizationId: org.organizationId } });
    if (!row) throw new AppError('NOT_FOUND', 'Booking not found.', 404);
    return { data: await this.prisma.enterpriseBooking.update({ where: { id }, data: { status: 'CANCELLED' } }) };
  }

  private async route(org: OrgContext, id: string) {
    const row = await this.prisma.enterpriseRoute.findFirst({ where: { id, organizationId: org.organizationId } });
    if (!row) throw new AppError('NOT_FOUND', 'Route not found.', 404);
    return row;
  }

  private async vehicle(org: OrgContext, id: string) {
    const row = await this.prisma.enterpriseVehicle.findFirst({ where: { id, organizationId: org.organizationId } });
    if (!row) throw new AppError('NOT_FOUND', 'Vehicle not found.', 404);
    return row;
  }
}
