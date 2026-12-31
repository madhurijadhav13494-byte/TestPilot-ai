import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth';
import { ExecutionModule } from '../../execution';
import { OrganizationsModule } from '../../organizations';
import { RepairApprovalController } from './repair-approval.controller';
import { RepairApprovalService } from './repair-approval.service';

@Module({
  imports: [AuthModule, OrganizationsModule, ExecutionModule],
  controllers: [RepairApprovalController],
  providers: [RepairApprovalService],
  exports: [RepairApprovalService],
})
export class RepairApprovalModule {}
