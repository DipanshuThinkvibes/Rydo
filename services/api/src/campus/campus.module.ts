import { Module } from '@nestjs/common';
import { CampusService } from './campus.service';
import { CampusSetupController } from './campus-setup.controller';
import { CampusFleetController } from './campus-fleet.controller';
import { CampusRoutesController } from './campus-routes.controller';
import { CampusRosterController } from './campus-roster.controller';
import { CampusStudentsController } from './campus-students.controller';
import { PlatformCampusController } from './platform-campus.controller';

/** RYDO Campus (school and college buses). Phase 1: set up the institute. Every route needs a valid Campus licence. */
@Module({
  controllers: [CampusSetupController, CampusFleetController, CampusRoutesController, CampusRosterController, CampusStudentsController, PlatformCampusController],
  providers: [CampusService],
})
export class CampusModule {}
