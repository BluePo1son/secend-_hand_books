/**
 * Accept/complete endpoints take no fields. With the global ValidationPipe's
 * whitelist + forbidNonWhitelisted, any forged body property is rejected with 400.
 */
export class EmptyActionDto {}
