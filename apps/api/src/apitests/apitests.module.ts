import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { OrganizationsModule } from '../organizations';
import { ApiTestsController } from './apitests.controller';
import { ApiTestsService } from './apitests.service';

@Module({
  imports: [AuthModule, OrganizationsModule],
  controllers: [ApiTestsController],
  providers: [ApiTestsService],
  exports: [ApiTestsService],
})
export class ApiTestsModule {}
