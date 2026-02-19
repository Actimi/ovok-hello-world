
import { MedplumClient } from '@medplum/core';
import { getConfig } from '../config';

export const medplum = new MedplumClient({
  onUnauthenticated: () => (window.location.href = '/'),
  baseUrl: getConfig().baseUrl,
});
