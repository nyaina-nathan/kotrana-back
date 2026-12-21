import { HttpStatus, ParseUUIDPipe } from '@nestjs/common';

/**
 * Path IDs are UUIDs. A malformed ID cannot name a resource, so it is
 * reported as not found instead of a validation error.
 */
export const resourceIdPipe = new ParseUUIDPipe({
  errorHttpStatusCode: HttpStatus.NOT_FOUND,
});
