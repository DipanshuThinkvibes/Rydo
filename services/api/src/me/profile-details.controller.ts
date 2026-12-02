import { Body, Controller, Get, Patch } from '@nestjs/common';
import { profileDetailsSchema, type ProfileDetails, type ProfileDetailsInput } from '@rydo/shared';
import { ZodPipe } from '../common/zod.pipe';
import { AppError } from '../common/app-error';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { OrgScoped } from '../tenancy/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

/**
 * Edit profile extras: work details (kept with the company, as HR saw them at sign-up), personal details and an alternate
 * contact (private to the person). Only the person reads or changes their own.
 */
@Controller('me/profile-details')
@OrgScoped()
export class ProfileDetailsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async read(org: OrgContext, userId: string): Promise<ProfileDetails> {
    const [user, m, reg] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { dateOfBirth: true, bloodGroup: true, homeAddress: true, altPhone: true, personalEmail: true } }),
      this.prisma.membership.findUniqueOrThrow({ where: { id: org.membershipId }, select: { employeeCode: true, department: { select: { name: true } } } }),
      this.prisma.employeeRegistration.findUnique({ where: { membershipId: org.membershipId } }),
    ]);
    return {
      work: {
        employeeId: m.employeeCode ?? reg?.employeeId ?? null,
        designation: reg?.designation ?? null,
        department: reg?.department ?? m.department?.name ?? null,
        office: reg?.office ?? null,
        managerName: reg?.managerName ?? null,
        managerEmail: reg?.managerEmail ?? null,
        editable: !!reg,
      },
      personal: { dateOfBirth: user.dateOfBirth ? user.dateOfBirth.toISOString().slice(0, 10) : null, bloodGroup: user.bloodGroup, homeAddress: user.homeAddress },
      alternate: { altPhone: user.altPhone, personalEmail: user.personalEmail },
    };
  }

  @Get()
  async get(@Auth() auth: AuthContext, @Org() org: OrgContext) {
    return { data: await this.read(org, auth.userId) };
  }

  @Patch()
  async update(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(profileDetailsSchema)) b: ProfileDetailsInput) {
    if (b.work) {
      const reg = await this.prisma.employeeRegistration.findUnique({ where: { membershipId: org.membershipId } });
      if (!reg) throw new AppError('CONFLICT', 'Your work details come from your company records. Ask HR to update them.', 409);
      if (b.work.managerEmail) {
        const company = await this.prisma.organization.findUniqueOrThrow({ where: { id: org.organizationId }, select: { emailDomains: true } });
        const me = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { email: true } });
        if (!company.emailDomains.includes(b.work.managerEmail.split('@')[1])) throw new AppError('VALIDATION_ERROR', `Your manager's email should end with @${company.emailDomains[0]}.`, 400, { 'work.managerEmail': `Use a @${company.emailDomains[0]} address` });
        if (b.work.managerEmail === me.email.toLowerCase()) throw new AppError('VALIDATION_ERROR', 'Your manager cannot be you.', 400, { 'work.managerEmail': "Use your manager's email" });
      }
      // Required at sign-up, so a work field can be changed but not emptied.
      const w = Object.fromEntries(Object.entries(b.work).filter(([, v]) => v !== undefined && v !== null));
      if (Object.keys(w).length) await this.prisma.employeeRegistration.update({ where: { id: reg.id }, data: w });
    }
    const userData: Record<string, unknown> = {};
    if (b.personal) {
      if (b.personal.dateOfBirth !== undefined) userData.dateOfBirth = b.personal.dateOfBirth ? new Date(b.personal.dateOfBirth) : null;
      if (b.personal.bloodGroup !== undefined) userData.bloodGroup = b.personal.bloodGroup;
      if (b.personal.homeAddress !== undefined) userData.homeAddress = b.personal.homeAddress;
    }
    if (b.alternate) {
      if (b.alternate.altPhone !== undefined) userData.altPhone = b.alternate.altPhone;
      if (b.alternate.personalEmail !== undefined) userData.personalEmail = b.alternate.personalEmail;
    }
    if (Object.keys(userData).length) await this.prisma.user.update({ where: { id: auth.userId }, data: userData });
    // What changed, not the values: these are private.
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'PROFILE_DETAILS_UPDATED', entityType: 'membership', entityId: org.membershipId, after: { work: Object.keys(b.work ?? {}), personal: Object.keys(b.personal ?? {}), alternate: Object.keys(b.alternate ?? {}) } });
    return { data: await this.read(org, auth.userId) };
  }
}
