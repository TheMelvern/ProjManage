import { useCallback, useEffect, useState } from 'react';
import api from '../../api/axiosConfig';

export interface WorkRequest {
  canDecide?: boolean;
  id: string;
  makerId: string | null;
  status: string;
  summary: string;
  kind: string;
  createdAt: string;
}

export function useWorkRequests(userId?: string) {
  const [requests, setRequests] = useState<WorkRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError(false);
    void api.get<{ data: WorkRequest[] }>('/reviews', { signal }).then(({ data }) => {
      if (!signal.aborted) setRequests(data.data);
    }).catch(() => {
      if (!signal.aborted) setError(true);
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [userId, revision]);

  const mine = requests.filter(item => item.makerId === userId);
  return {
    loading, error, refresh,
    checking: requests.filter(item => item.canDecide),
    returned: mine.filter(item => item.status === 'RETURNED'),
    waiting: mine.filter(item => item.status === 'PENDING'),
    completed: mine.filter(item => item.status !== 'RETURNED' && item.status !== 'PENDING'),
  };
}
