import { API_BASE_URL } from '../config';
import { createApiClient, createWxStorage, createWxTransport } from './api-client';
import { createApiService } from './api';

export const runtimeStorage = createWxStorage();

const client = createApiClient({
  baseUrl: API_BASE_URL,
  storage: runtimeStorage,
  transport: createWxTransport(),
});

export const api = createApiService(client);
