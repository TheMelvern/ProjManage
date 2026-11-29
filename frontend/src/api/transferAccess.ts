import { isAxiosError } from 'axios';
import api from './axiosConfig';

export async function requireTransferAccess(action: 'leave.export' | 'reports.export' | 'users.import' | 'users.export') {
  try {
    await api.get('/profile/transfer-access/' + action);
  } catch (failure) {
    if (isAxiosError<{ message?: string }>(failure) && failure.response?.status === 403) {
      throw new Error(failure.response.data.message || 'You do not have permission for this transfer.');
    }
    throw new Error('Could not verify transfer permission. Try again.');
  }
}
