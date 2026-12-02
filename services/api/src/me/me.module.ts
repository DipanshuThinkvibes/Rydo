import { Module } from '@nestjs/common';
import { ProfileDetailsController } from './profile-details.controller';
import { MeController } from './me.controller';
import { HighlightsController } from './highlights.controller';
import { SettingsController } from './settings.controller';
import { MeService } from './me.service';

@Module({ controllers: [MeController, SettingsController, HighlightsController, ProfileDetailsController], providers: [MeService], exports: [MeService] })
export class MeModule {}