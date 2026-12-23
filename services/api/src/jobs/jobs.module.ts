import { Inject, Injectable, Logger, Module, OnApplicationBootstrap } from '@nestjs/common';
import { JOB_QUEUE, JobQueue } from '../adapters/job-queue';
import { RidesModule } from '../rides/rides.module';
import { RideGeneratorService } from '../rides/ride-generator.service';
import { BookingService } from '../rides/booking.service';
import { RideStartWatchService } from '../rides/ride-start-watch.service';
import { DriversModule } from '../drivers/drivers.module';
import { DocumentExpiryService } from '../drivers/document-expiry.service';
import { TripService } from '../tracking/trip.service';
import { WaitlistService } from '../commute/waitlist.service';
import { CommuteService } from '../commute/commute.service';
import { RideAlertsService } from '../commute/ride-alerts.service';
import { RegularRidesService } from '../rides/regular-rides.service';
import { CalendarModule } from '../calendar/calendar.module';
import { CalendarService } from '../calendar/calendar.service';
import { AdminModule } from '../admin/admin.module';
import { ClientCareService } from '../admin/client-care.service';
import { EmployeeImportService } from '../admin/employee-import.service';
import { EngagementModule } from '../engagement/engagement.module';
import { ChatService } from '../engagement/chat.service';

const TZ = 'Asia/Kolkata';

/** Registers every scheduled job in one place. Times are India time. */
@Injectable()
export class JobsRegistry implements OnApplicationBootstrap {
  private readonly log = new Logger('Jobs');

  constructor(
    @Inject(JOB_QUEUE) private readonly jobs: JobQueue,
    private readonly rides: RideGeneratorService,
    private readonly expiry: DocumentExpiryService,
    private readonly booking: BookingService,
    private readonly trips: TripService,
    private readonly waitlist: WaitlistService,
    private readonly commute: CommuteService,
    private readonly calendar: CalendarService,
    private readonly care: ClientCareService,
    private readonly imports: EmployeeImportService,
    private readonly chat: ChatService,
    private readonly alerts: RideAlertsService,
    private readonly regular: RegularRidesService,
    private readonly startWatch: RideStartWatchService,
  ) {}

  async onApplicationBootstrap() {
    await this.jobs.work('rides.generate', async () => {
      this.log.log(`Generated ${await this.rides.generateAll()} rides`);
      this.log.log(`Waitlist: ${await this.waitlist.checkAll()} matched after generation`);
      this.log.log(`Regular riders: ${await this.regular.fillAll()} seats booked after generation`);
      this.log.log(`Ride alerts: ${await this.alerts.check()} people told about new rides`);
    });
    // Evening: book the next two days for everyone with auto-book on (commute planner).
    // Soon after a driver publishes or changes a ride (debounced: see queue()).
    await this.jobs.work('alerts.check', async () => this.log.log(`Ride alerts: ${await this.alerts.check()} people told about new rides`));
    await this.jobs.work('regular.fill', async () => this.log.log(`Regular riders: ${await this.regular.fillAll()} seats booked`));
    await this.jobs.work('commute.autobook', async () => this.log.log(`Commute planner: ${await this.commute.planAll(2)} legs handled`));
    await this.jobs.schedule('commute.autobook', '0 19 * * *', TZ);
    await this.jobs.schedule('rides.generate', '30 0 * * *', TZ);
    await this.jobs.work('documents.expiry', async () => this.log.log(`Document expiry: ${JSON.stringify(await this.expiry.run())}`));
    await this.jobs.schedule('documents.expiry', '0 1 * * *', TZ);
    await this.jobs.work('tracking.retention', async () => this.log.log(`GPS partitions: ${JSON.stringify(await this.trips.retention())}`));
    await this.jobs.schedule('tracking.retention', '0 2 * * *', TZ);
    // Every 5 minutes: remind drivers to start rides that are due, and cancel rides not started 2 hours after departure.
    await this.jobs.work('rides.start-watch', async () => {
      const r = await this.startWatch.run();
      if (r.reminded || r.cancelled) this.log.log(`Ride start watch: ${JSON.stringify(r)}`);
    });
    await this.jobs.schedule('rides.start-watch', '*/5 * * * *', TZ);
    // Chat is kept for 3 months: older messages are deleted every night.
    await this.jobs.work('chat.retention', async () => this.log.log(`Chat: deleted ${await this.chat.retention()} messages older than 3 months`));
    await this.jobs.schedule('chat.retention', '30 2 * * *', TZ);
    // Also once at start-up, so a fresh server never writes GPS points into the catch-all partition.
    await this.trips.retention().catch((e) => this.log.error(`GPS partitions: ${(e as Error).message}`));
    // Sent per request with a delay: the driver didn't answer in time.
    await this.jobs.work<{ requestId: string }>('requests.expire', (d) => this.booking.expire(d.requestId));
    // Google Calendar: after a ride change that touched this person, and every 10 minutes for everyone connected
    // (rides the planner makes overnight, seat counts, plans stopped without a notice).
    // Welcome emails for people added from an import file, sent one at a time after the import answers.
    await this.jobs.work<{ organizationId: string; membershipIds: string[] }>('employees.welcome', async (d) => this.log.log(`Import welcome emails: ${JSON.stringify(await this.imports.sendWelcome(d.organizationId, d.membershipIds))}`));
    await this.jobs.work<{ membershipId: string }>('calendar.sync', async (d) => void (await this.calendar.sync(d.membershipId)));
    await this.jobs.work('calendar.sync-all', async () => this.log.log(`Calendar: ${JSON.stringify(await this.calendar.syncAll())}`));
    await this.jobs.schedule('calendar.sync-all', '*/10 * * * *', TZ);
    // RYDO and its clients: licence end-date reminders every morning, last month's report on the 1st.
    await this.jobs.work('licenses.remind', async () => this.log.log(`Licence reminders: ${JSON.stringify(await this.care.licenceReminders())}`));
    await this.jobs.schedule('licenses.remind', '0 9 * * *', TZ);
    await this.jobs.work('clients.monthly-report', async () => this.log.log(`Monthly reports: ${JSON.stringify(await this.care.monthlyReports())}`));
    await this.jobs.schedule('clients.monthly-report', '0 8 1 * *', TZ);
  }
}

@Module({ imports: [RidesModule, DriversModule, CalendarModule, AdminModule, EngagementModule], providers: [JobsRegistry] })
export class JobsModule {}