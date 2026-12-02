import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { calendarConnectSchema, calendarResolveSchema, calendarRideSchema, calendarSettingsSchema, type CalendarConnect, type CalendarResolve, type CalendarSettings } from '@rydo/shared';
import { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { OrgScoped } from '../tenancy/decorators';
import { CalendarService } from './calendar.service';

/** A rider's or driver's own Google Calendar link. Only their own rides, only in their own company. */
@Controller('me/calendar')
@OrgScoped('RIDER', 'DRIVER')
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @Get()
  async view(@Org() org: OrgContext) {
    return { data: await this.calendar.view(org) };
  }

  /** The Google page where the person allows RYDO to keep its own calendar. */
  @Get('connect-url')
  connectUrl(@Org() org: OrgContext) {
    return { data: this.calendar.connectUrl(org) };
  }

  @Post('connect')
  @HttpCode(200)
  async connect(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(calendarConnectSchema)) b: CalendarConnect) {
    return { data: await this.calendar.connect(auth, org, b.code, b.state) };
  }

  @Patch()
  async settings(@Org() org: OrgContext, @Body(new ZodPipe(calendarSettingsSchema)) b: CalendarSettings) {
    return { data: await this.calendar.updateSettings(org, b) };
  }

  @Delete()
  async disconnect(@Auth() auth: AuthContext, @Org() org: OrgContext) {
    return { data: await this.calendar.disconnect(auth, org) };
  }

  @Post('sync')
  @HttpCode(200)
  async sync(@Org() org: OrgContext) {
    return { data: await this.calendar.syncNow(org) };
  }

  @Put('rides/:rideId')
  async ride(@Org() org: OrgContext, @Param('rideId', ParseUUIDPipe) rideId: string, @Body(new ZodPipe(calendarRideSchema)) b: z.infer<typeof calendarRideSchema>) {
    return { data: await this.calendar.setIncluded(org, rideId, b.included) };
  }

  @Post('rides/:rideId/resolve')
  @HttpCode(200)
  async resolve(@Org() org: OrgContext, @Param('rideId', ParseUUIDPipe) rideId: string, @Body(new ZodPipe(calendarResolveSchema)) b: CalendarResolve) {
    return { data: await this.calendar.resolve(org, rideId, b) };
  }
}
