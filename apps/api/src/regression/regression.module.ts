import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { DatabaseModule } from '../common/database';
import { OrganizationsModule } from '../organizations';
import { RegressionController } from './regression.controller';
import { RegressionService } from './regression.service';

@Module({
  imports: [AuthModule, DatabaseModule, OrganizationsModule],
  controllers: [RegressionController],
  providers: [RegressionService],
  exports: [RegressionService],
})
export class RegressionModule {}
