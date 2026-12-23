import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthenticationModule, type Duration } from '@nestjs/authentication';
import { ActivityModule } from './activity/activity.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BodyWeightsModule } from './body-weights/body-weights.module.js';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { validateEnv } from './config/env.js';
import { ExercisesModule } from './exercises/exercises.module.js';
import { LibraryModule } from './library/library.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ProgressModule } from './progress/progress.module.js';
import { SplitModule } from './split/split.module.js';
import { SyncModule } from './sync/sync.module.js';
import { WorkoutsModule } from './workouts/workouts.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv,
    }),
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        accessToken: {
          key: config.getOrThrow<string>('JWT_SECRET'),
          ttl: config.getOrThrow<string>('ACCESS_TOKEN_TTL') as Duration,
        },
        refreshToken: {
          ttl: config.getOrThrow<string>('REFRESH_TOKEN_TTL') as Duration,
          absoluteTtl: config.getOrThrow<string>(
            'REFRESH_TOKEN_ABSOLUTE_TTL',
          ) as Duration,
        },
      }),
    }),
    PrismaModule,
    AuthModule,
    LibraryModule,
    ExercisesModule,
    BodyWeightsModule,
    WorkoutsModule,
    ProgressModule,
    ActivityModule,
    SplitModule,
    SyncModule,
  ],
  providers: [
    {
      provide: APP_PIPE,
      useValue: new StandardSchemaValidationPipe(),
    },
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter,
    },
  ],
})
export class AppModule {}
