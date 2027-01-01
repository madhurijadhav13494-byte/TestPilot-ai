import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { OrganizationsModule } from '../organizations';
import { RepairApprovalModule } from './approval';
import { RepairController } from './repair.controller';
import { RepairService } from './repair.service';

@Module({
  imports: [AuthModule, OrganizationsModule, RepairApprovalModule],
  controllers: [RepairController],
  providers: [RepairService],
  exports: [RepairService],
})
export class RepairModule {}
