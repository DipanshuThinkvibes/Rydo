import { Body, Controller, Delete, Get, Headers, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Put, UploadedFile, UseInterceptors } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { busSchema, staffLeaveSchema, staffSchema, type BusInput, type StaffInput } from '@rydo/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { CampusService } from './campus.service';
import { CampusOffice, TRANSPORT_ROLES, VIEW_ROLES, busPapers, busProblems, dbDay, isoDay, onLeave, staffProblems } from './campus-rules';
import { STORAGE_ADAPTER, type StorageAdapter } from '../adapters/storage.adapter';
import { Public } from '../auth/public.decorator';

type Bus = Prisma.CampusBusGetPayload<{ include: { routes: { select: { id: true; name: true } } } }>;
type Staff = Prisma.CampusStaffGetPayload<{ include: { drivingRoutes: { select: { id: true; name: true } }; attendRoutes: { select: { id: true; name: true } } } }>;
const gpsLocationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speedKph: z.number().min(0).max(300).nullable().optional(),
  heading: z.number().min(0).max(360).nullable().optional(),
  recordedAt: z.string().datetime().optional(),
});

/** W-06 Buses and W-07 Drivers & attendants. */
@Controller('admin/campus')
export class CampusFleetController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly campus: CampusService,
    @Inject(STORAGE_ADAPTER) private readonly storage: StorageAdapter,
  ) {}

  private busRow(b: Bus, today: string) {
    return {
      id: b.id,
      number: b.number,
      plateNumber: b.plateNumber,
      seats: b.seats,
      hasCctv: b.hasCctv,
      hasGps: b.hasGps,
      gpsDeviceId: b.gpsDeviceId,
      gps: b.gpsLastLat !== null && b.gpsLastLng !== null ? { lat: b.gpsLastLat, lng: b.gpsLastLng, speedKph: b.gpsSpeedKph, heading: b.gpsHeading, seenAt: b.gpsLastSeenAt?.toISOString() ?? null } : null,
      inWorkshop: b.inWorkshop,
      fitnessUntil: isoDay(b.fitnessUntil),
      insuranceUntil: isoDay(b.insuranceUntil),
      permitUntil: isoDay(b.permitUntil),
      pucUntil: isoDay(b.pucUntil),
      papers: busPapers(b, today),
      problems: busProblems(b, today),
      routes: b.routes,
    };
  }

  private async staffRow(s: Staff, today: string) {
    return {
      id: s.id,
      kind: s.kind,
      name: s.name,
      phone: s.phone,
      email: s.email,
      hasSignIn: !!s.membershipId,
      policeCheck: s.policeCheck,
      idProofType: s.idProofType,
      idProofNumber: s.idProofNumber,
      idProofUrl: s.idProofKey ? await this.storage.signedReadUrl(s.idProofKey, 600).catch(() => null) : null,
      licenceNumber: s.licenceNumber,
      licenceUntil: isoDay(s.licenceUntil),
      onLeaveFrom: isoDay(s.onLeaveFrom),
      onLeaveUntil: isoDay(s.onLeaveUntil),
      onLeaveToday: onLeave(s, today),
      active: s.active,
      problems: staffProblems(s, today),
      routes: [...s.drivingRoutes, ...s.attendRoutes],
    };
  }

  // ── Buses ──

  @Get('buses')
  @CampusOffice(VIEW_ROLES)
  async buses(@Org() org: OrgContext) {
    const [{ today }, rows] = await Promise.all([
      this.campus.institute(org.organizationId),
      this.prisma.campusBus.findMany({ where: { organizationId: org.organizationId }, include: { routes: { where: { active: true }, select: { id: true, name: true } } }, orderBy: { number: 'asc' } }),
    ]);
    return { data: rows.map((b) => this.busRow(b, today)) };
  }

  private busData(b: BusInput) {
    const { gpsToken, ...rest } = b;
    return { ...rest, ...(gpsToken ? { gpsToken: createHash('sha256').update(gpsToken).digest('hex') } : {}), fitnessUntil: dbDay(b.fitnessUntil), insuranceUntil: dbDay(b.insuranceUntil), permitUntil: dbDay(b.permitUntil), pucUntil: dbDay(b.pucUntil) };
  }

  /** Vendor-neutral GPS webhook. A tracker posts its coordinates using the device id and token configured on the bus. */
  @Public()
  @Post('integrations/gps/campus/:deviceId/location')
  async ingestGps(@Param('deviceId') deviceId: string, @Headers('x-gps-token') token: string | undefined, @Body() raw: unknown) {
    const b = gpsLocationSchema.safeParse(raw);
    if (!b.success) throw new AppError('VALIDATION_ERROR', 'Send valid GPS coordinates.', 400, { location: 'latitude and longitude are required' });
    if (!token) throw new AppError('UNAUTHENTICATED', 'Missing GPS device token.', 401);
    const bus = await this.prisma.campusBus.findFirst({ where: { gpsDeviceId: deviceId }, select: { id: true, gpsToken: true } });
    if (!bus || !bus.gpsToken || createHash('sha256').update(token).digest('hex') !== bus.gpsToken) throw new AppError('UNAUTHENTICATED', 'Invalid GPS device credentials.', 401);
    const seenAt = b.data.recordedAt ? new Date(b.data.recordedAt) : new Date();
    await this.prisma.campusBus.update({ where: { id: bus.id }, data: { hasGps: true, gpsLastLat: b.data.latitude, gpsLastLng: b.data.longitude, gpsSpeedKph: b.data.speedKph ?? null, gpsHeading: b.data.heading ?? null, gpsLastSeenAt: seenAt } });
    return { data: { received: true, seenAt: seenAt.toISOString() } };
  }

  @Post('buses')
  @CampusOffice(TRANSPORT_ROLES)
  async addBus(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(busSchema)) b: BusInput) {
    const { vehicleLimit, today } = await this.campus.institute(org.organizationId);
    if (vehicleLimit !== null && (await this.prisma.campusBus.count({ where: { organizationId: org.organizationId } })) >= vehicleLimit) {
      throw new AppError('SEAT_LIMIT', `Your Campus licence covers ${vehicleLimit} buses. Ask RYDO to raise the limit.`, 409);
    }
    const row = await this.prisma.campusBus
      .create({ data: { organizationId: org.organizationId, ...this.busData(b) }, include: { routes: { select: { id: true, name: true } } } })
      .catch((e) => this.plateClash(e));
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_BUS_ADDED', entityType: 'campus_bus', entityId: row.id, after: b });
    return { data: this.busRow(row, today) };
  }

  @Patch('buses/:id')
  @CampusOffice(TRANSPORT_ROLES)
  async updateBus(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(busSchema)) b: BusInput) {
    const before = await this.prisma.campusBus.findFirst({ where: { id, organizationId: org.organizationId } });
    if (!before) throw new AppError('NOT_FOUND', 'Bus not found.', 404);
    if (b.seats < before.seats) {
      // Fewer seats must still hold the students of the route this bus runs.
      const route = await this.prisma.campusRoute.findFirst({ where: { organizationId: org.organizationId, busId: id, active: true }, select: { id: true, name: true } });
      const n = route ? ((await this.campus.studentsPerRoute(org.organizationId)).get(route.id) ?? 0) : 0;
      if (route && n > b.seats) throw new AppError('ROUTE_FULL', `${route.name} has ${n} students, so this bus needs at least ${n} seats.`, 409, { seats: `At least ${n}` });
    }
    const row = await this.prisma.campusBus
      .update({ where: { id }, data: this.busData(b), include: { routes: { where: { active: true }, select: { id: true, name: true } } } })
      .catch((e) => this.plateClash(e));
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_BUS_UPDATED', entityType: 'campus_bus', entityId: id, before: { number: before.number, plateNumber: before.plateNumber, seats: before.seats, inWorkshop: before.inWorkshop, ...this.dates(before) }, after: b });
    return { data: this.busRow(row, (await this.campus.institute(org.organizationId)).today) };
  }

  @Delete('buses/:id')
  @HttpCode(200)
  @CampusOffice(TRANSPORT_ROLES)
  async deleteBus(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const bus = await this.prisma.campusBus.findFirst({ where: { id, organizationId: org.organizationId }, include: { routes: { select: { name: true } } } });
    if (!bus) throw new AppError('NOT_FOUND', 'Bus not found.', 404);
    if (bus.routes.length) throw new AppError('CONFLICT', `${bus.number} is on ${bus.routes[0].name}. Take it off the route first.`, 409);
    await this.prisma.campusBus.delete({ where: { id } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_BUS_DELETED', entityType: 'campus_bus', entityId: id, before: { number: bus.number, plateNumber: bus.plateNumber } });
    return { data: { id } };
  }

  private dates(b: { fitnessUntil: Date | null; insuranceUntil: Date | null; permitUntil: Date | null; pucUntil: Date | null }) {
    return { fitnessUntil: isoDay(b.fitnessUntil), insuranceUntil: isoDay(b.insuranceUntil), permitUntil: isoDay(b.permitUntil), pucUntil: isoDay(b.pucUntil) };
  }

  private plateClash(e: unknown): never {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new AppError('CONFLICT', 'A bus with this number plate is already on your list.', 409, { plateNumber: 'Already added' });
    throw e;
  }

  // ── Drivers and attendants ──

  @Get('staff')
  @CampusOffice(VIEW_ROLES)
  async staff(@Org() org: OrgContext) {
    const [{ today }, rows] = await Promise.all([
      this.campus.institute(org.organizationId),
      this.prisma.campusStaff.findMany({
        where: { organizationId: org.organizationId },
        include: { drivingRoutes: { where: { active: true }, select: { id: true, name: true } }, attendRoutes: { where: { active: true }, select: { id: true, name: true } } },
        orderBy: [{ active: 'desc' }, { kind: 'asc' }, { name: 'asc' }],
      }),
    ]);
    return { data: await Promise.all(rows.map((s) => this.staffRow(s, today))) };
  }

  /**
   * With an email, the person gets a sign-in for the driver or attendant app (Phase 2): a membership with BUS_DRIVER or
   * ATTENDANT. Sign-in by mobile number needs an SMS provider, which is an open point.
   */
  private async linkAccount(tx: Prisma.TransactionClient, organizationId: string, s: { email: string; name: string; kind: 'DRIVER' | 'ATTENDANT' }) {
    const role = s.kind === 'DRIVER' ? 'BUS_DRIVER' : 'ATTENDANT';
    const user = await tx.user.upsert({ where: { email: s.email }, update: {}, create: { email: s.email, name: s.name } });
    const m = await tx.membership.upsert({
      where: { organizationId_userId: { organizationId, userId: user.id } },
      update: {},
      create: { organizationId, userId: user.id, status: 'ACTIVE', joinedVia: 'ADDED_BY_ADMIN', decidedAt: new Date() },
    });
    if (await tx.campusStaff.findUnique({ where: { membershipId: m.id } })) throw new AppError('CONFLICT', 'This email already belongs to another driver or attendant.', 409, { email: 'Already used' });
    await tx.membershipRole.upsert({ where: { membershipId_role: { membershipId: m.id, role } }, update: {}, create: { membershipId: m.id, role } });
    return m.id;
  }

  @Post('staff')
  @CampusOffice(TRANSPORT_ROLES)
  async addStaff(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(staffSchema)) b: StaffInput) {
    const id = await this.prisma.$transaction(async (tx) => {
      const membershipId = b.email ? await this.linkAccount(tx, org.organizationId, { email: b.email, name: b.name, kind: b.kind }) : null;
      const row = await tx.campusStaff.create({
        data: { organizationId: org.organizationId, ...b, licenceUntil: dbDay(b.licenceUntil), membershipId },
      });
      await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_STAFF_ADDED', entityType: 'campus_staff', entityId: row.id, after: b }, tx);
      return row.id;
    });
    return { data: { id } };
  }

  @Patch('staff/:id')
  @CampusOffice(TRANSPORT_ROLES)
  async updateStaff(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(staffSchema)) b: StaffInput) {
    const before = await this.prisma.campusStaff.findFirst({ where: { id, organizationId: org.organizationId } });
    if (!before) throw new AppError('NOT_FOUND', 'Person not found.', 404);
    if (before.kind !== b.kind) throw new AppError('VALIDATION_ERROR', 'A driver cannot become an attendant (or the other way). Add them again instead.', 400, { kind: 'Cannot change' });
    if (before.email && b.email !== before.email) throw new AppError('VALIDATION_ERROR', 'The sign-in email cannot be changed once it is set.', 400, { email: 'Cannot change' });
    await this.prisma.$transaction(async (tx) => {
      const membershipId = !before.email && b.email ? await this.linkAccount(tx, org.organizationId, { email: b.email, name: b.name, kind: b.kind }) : before.membershipId;
      await tx.campusStaff.update({ where: { id }, data: { ...b, licenceUntil: dbDay(b.licenceUntil), membershipId } });
      await this.audit.log(
        { organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_STAFF_UPDATED', entityType: 'campus_staff', entityId: id, before: { policeCheck: before.policeCheck, licenceUntil: isoDay(before.licenceUntil), phone: before.phone }, after: b },
        tx,
      );
    });
    return { data: { id } };
  }

  @Post('staff/:id/id-proof')
  @CampusOffice(TRANSPORT_ROLES)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async uploadIdProof(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File) {
    if (!file || !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.mimetype)) throw new AppError('VALIDATION_ERROR', 'Upload a JPG, PNG, WebP or PDF up to 5 MB.', 400, { file: 'JPG, PNG, WebP or PDF, max 5 MB' });
    const staff = await this.prisma.campusStaff.findFirst({ where: { id, organizationId: org.organizationId } });
    if (!staff) throw new AppError('NOT_FOUND', 'Person not found.', 404);
    const ext = file.mimetype === 'application/pdf' ? 'pdf' : file.mimetype.split('/')[1].replace('jpeg', 'jpg');
    const key = `orgs/${org.organizationId}/campus-staff/${id}/id-proof-${Date.now()}.${ext}`;
    await this.storage.put(key, file.buffer, file.mimetype);
    await this.prisma.campusStaff.update({ where: { id }, data: { idProofKey: key } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_STAFF_ID_PROOF_UPLOADED', entityType: 'campus_staff', entityId: id, after: { type: staff.idProofType } });
    return { data: { id, idProofUrl: await this.storage.signedReadUrl(key, 600) } };
  }

  /** Leave (both dates) or back from leave (both null). A person on leave is blocked from the duty roster for those days. */
  @Put('staff/:id/leave')
  @CampusOffice(TRANSPORT_ROLES)
  async leave(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(staffLeaveSchema)) b: z.infer<typeof staffLeaveSchema>) {
    const { count } = await this.prisma.campusStaff.updateMany({ where: { id, organizationId: org.organizationId }, data: { onLeaveFrom: dbDay(b.from), onLeaveUntil: dbDay(b.until) } });
    if (!count) throw new AppError('NOT_FOUND', 'Person not found.', 404);
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_STAFF_LEAVE', entityType: 'campus_staff', entityId: id, after: b });
    return { data: { id } };
  }

  /** Someone who leaves the school: off every route, sign-in suspended. Records stay for the history. */
  @Post('staff/:id/active')
  @HttpCode(200)
  @CampusOffice(TRANSPORT_ROLES)
  async setActive(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ active: z.boolean() }))) b: { active: boolean }) {
    const s = await this.prisma.campusStaff.findFirst({ where: { id, organizationId: org.organizationId } });
    if (!s) throw new AppError('NOT_FOUND', 'Person not found.', 404);
    await this.prisma.$transaction(async (tx) => {
      await tx.campusStaff.update({ where: { id }, data: { active: b.active } });
      if (!b.active) {
        await tx.campusRoute.updateMany({ where: { organizationId: org.organizationId, driverId: id }, data: { driverId: null } });
        await tx.campusRoute.updateMany({ where: { organizationId: org.organizationId, attendantId: id }, data: { attendantId: null } });
      }
      if (s.membershipId) await tx.membership.update({ where: { id: s.membershipId }, data: { status: b.active ? 'ACTIVE' : 'SUSPENDED' } });
      await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: b.active ? 'CAMPUS_STAFF_REACTIVATED' : 'CAMPUS_STAFF_DEACTIVATED', entityType: 'campus_staff', entityId: id }, tx);
    });
    return { data: { id, active: b.active } };
  }
}
