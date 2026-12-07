import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { employeeImportSchema, IMPORT_ROLES_FOR, type EmployeeImport } from '@rydo/shared';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { OrgScoped, PlatformAdmin } from '../tenancy/decorators';
import { EmployeeImportService } from './employee-import.service';

/** HR or the Org admin adds many employees of their own company from a file. */
@Controller('admin/members')
export class OrgEmployeeImportController {
  constructor(private readonly imports: EmployeeImportService) {}

  @Post('import')
  @HttpCode(200)
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  run(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(employeeImportSchema)) b: EmployeeImport) {
    const allowed = org.roles.includes('ORG_ADMIN') ? IMPORT_ROLES_FOR.ORG_ADMIN : IMPORT_ROLES_FOR.HR_ADMIN;
    return this.imports.run(org.organizationId, { kind: 'ORG', userId: auth.userId, membershipId: org.membershipId, allowed }, b).then((data) => ({ data }));
  }
}

/** The RYDO Super Admin adds a client's employees from the file the client sent, for example while onboarding it. */
@Controller('admin/platform/organizations/:orgId/employees')
@PlatformAdmin()
export class PlatformEmployeeImportController {
  constructor(private readonly imports: EmployeeImportService) {}

  @Post('import')
  @HttpCode(200)
  run(@Auth() auth: AuthContext, @Param('orgId', ParseUUIDPipe) orgId: string, @Body(new ZodPipe(employeeImportSchema)) b: EmployeeImport) {
    return this.imports.run(orgId, { kind: 'PLATFORM', userId: auth.userId, allowed: IMPORT_ROLES_FOR.PLATFORM }, b).then((data) => ({ data }));
  }
}
