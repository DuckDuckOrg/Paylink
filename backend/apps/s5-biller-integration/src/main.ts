import 'reflect-metadata';
import { bootstrap } from '@paylink/platform';
import { AppModule } from './app.module';

void bootstrap(AppModule, 's5-biller-integration');
