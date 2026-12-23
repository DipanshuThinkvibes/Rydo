import { Module } from '@nestjs/common';
import { RideGeneratorService } from './ride-generator.service';
import { RidePlansController } from './ride-plans.controller';
import { AdminRidesController } from './admin-rides.controller';
import { MatchingService } from './matching.service';
import { BookingService } from './booking.service';
import { RideStartWatchService } from './ride-start-watch.service';
import { MismatchService } from './mismatch.service';
import { TripsController } from './trips.controller';
import { CommuteController } from '../commute/commute.controller';
import { PlacesController } from '../commute/places.controller';
import { PlacesService } from '../commute/places.service';
import { CommuteService } from '../commute/commute.service';
import { WaitlistService } from '../commute/waitlist.service';
import { RideAlertsService } from '../commute/ride-alerts.service';
import { RegularRidesService } from './regular-rides.service';
import { ShareExtrasController } from './share-extras.controller';

@Module({
  controllers: [RidePlansController, AdminRidesController, TripsController, CommuteController, PlacesController, ShareExtrasController],
  providers: [RideGeneratorService, MatchingService, BookingService, RideStartWatchService, MismatchService, WaitlistService, CommuteService, PlacesService, RideAlertsService, RegularRidesService],
  exports: [RideGeneratorService, BookingService, RideStartWatchService, MismatchService, MatchingService, WaitlistService, CommuteService, RideAlertsService, RegularRidesService],
})
export class RidesModule {}