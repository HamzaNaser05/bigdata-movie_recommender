import { useQuery } from '@tanstack/react-query';
import { api } from '../api/rest';

export function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => api.health({ signal }),
    refetchInterval: 10_000,
    retry: false,
  });
}

export function useGenres(sort = 'ratingCount') {
  return useQuery({
    queryKey: ['genres', sort],
    queryFn: ({ signal }) => api.genres(sort, { signal }).then((b) => b.data),
  });
}

export function useYears(range = {}) {
  return useQuery({
    queryKey: ['years', range],
    queryFn: ({ signal }) => api.years(range, { signal }).then((b) => b.data),
  });
}

// Polls every 5 s until the WebSocket push (Phase 4) replaces it.
export function useTrending(limit = 10) {
  return useQuery({
    queryKey: ['trending', limit],
    queryFn: ({ signal }) => api.trending(limit, { signal }),
    refetchInterval: 5000,
  });
}

export function useAlerts(limit = 20) {
  return useQuery({
    queryKey: ['alerts', limit],
    queryFn: ({ signal }) => api.alerts(limit, { signal }).then((b) => b.data),
    refetchInterval: 5000,
  });
}

export function useBenchmarks(params = {}) {
  return useQuery({
    queryKey: ['benchmarks', params],
    queryFn: ({ signal }) => api.benchmarks({ limit: 500, ...params }, { signal }).then((b) => b.data),
  });
}
