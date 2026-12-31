import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { OrganizationsModule } from '../organizations';
import { ReportsNotificationsModule } from './notifications';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [AuthModule, OrganizationsModule, ReportsNotificationsModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService, ReportsNotificationsModule],
})
export class ReportsModule {}
