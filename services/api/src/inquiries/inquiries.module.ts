import { Module } from '@nestjs/common';
import { PublicContactController } from './inquiries.controller';
import { InquiriesAdminController, PublicOnboardingController } from './onboarding';

@Module({ controllers: [PublicContactController, InquiriesAdminController, PublicOnboardingController] })
export class InquiriesModule {}
