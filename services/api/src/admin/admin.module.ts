import { Module } from '@nestjs/common';
import { EmployeeFileImportController } from './employee-file-import.controller';
import { PlatformOrgsController } from './platform-orgs.controller';
import { PlatformInsightsController } from './platform-insights.controller';
import { PlatformPeopleController } from './platform-people.controller';
import { PlatformImpactController } from './platform-impact.controller';
import { PlatformLicensesController } from './platform-licenses.controller';
import { PlatformCareController } from './platform-care.controller';
import { ClientCareService } from './client-care.service';
import { ReportsController } from './reports.controller';
import { MembersController } from './members.controller';
import { OrgEmployeeImportController, PlatformEmployeeImportController } from './employee-import.controller';
import { EmployeeImportService } from './employee-import.service';
import { OrgController } from './org.controller';
import { PlatformStructureController, StructureController } from './structure.controller';
import { InvitesController } from './invites.controller';
import { OrgCompanyIssuesController, PlatformCompanyIssuesController } from './company-issues.controller';
import { CompanyAccountController } from './company-account.controller';

@Module({
  controllers: [PlatformOrgsController, PlatformInsightsController, PlatformPeopleController, PlatformImpactController, PlatformLicensesController, PlatformCareController, ReportsController, OrgEmployeeImportController, MembersController, OrgController, StructureController, PlatformStructureController, InvitesController, OrgCompanyIssuesController, PlatformCompanyIssuesController, PlatformEmployeeImportController, CompanyAccountController, EmployeeFileImportController],
  providers: [ClientCareService, EmployeeImportService],
  exports: [ClientCareService, EmployeeImportService],
})
export class AdminModule {}
