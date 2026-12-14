import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/rest';
import { subscribeLiveUpdates } from '../api/ws';

function useLiveRefresh(queryName) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    return subscribeLiveUpdates((message) => {
      if (message.type === 'connected') {
        setConnected(true);
        queryClient.invalidateQueries({ queryKey: [queryName] });
      }
      if (message.type === 'disconnected') setConnected(false);
      if (message.type === 'live-update') {
        queryClient.invalidateQueries({ queryKey: [queryName] });
      }
    });
  }, [queryClient, queryName]);

  return connected;
}

export function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => api.health({ signal }),
    refetchInterval: 10000,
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

export function useTrending(limit = 10) {
  const connected = useLiveRefresh('trending');

  return useQuery({
    queryKey: ['trending', limit],
    queryFn: ({ signal }) => api.trending(limit, { signal }),
    refetchInterval: connected ? 30000 : 5000,
  });
}

export function useAlerts(limit = 20) {
  const connected = useLiveRefresh('alerts');

  return useQuery({
    queryKey: ['alerts', limit],
    queryFn: ({ signal }) => api.alerts(limit, { signal }).then((b) => b.data),
    refetchInterval: connected ? 30000 : 5000,
  });
}

export function useBenchmarks(params = {}) {
  return useQuery({
    queryKey: ['benchmarks', params],
    queryFn: ({ signal }) => api.benchmarks({ limit: 500, ...params }, { signal }).then((b) => b.data),
  });
}

export function useKafkaEvents(paused = false) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    return subscribeLiveUpdates((message) => {
      if (message.type === 'connected') setConnected(true);
      if (message.type === 'disconnected') setConnected(false);
      if (!paused && ['connected', 'kafka-update'].includes(message.type)) {
        queryClient.invalidateQueries({ queryKey: ['kafka-events'] });
      }
    });
  }, [queryClient, paused]);

  return useQuery({
    queryKey: ['kafka-events'],
    queryFn: ({ signal }) => api.kafkaEvents({ signal }).then((b) => b.data),
    enabled: !paused,
    refetchInterval: paused ? false : connected ? 30000 : 2000,
    refetchOnWindowFocus: !paused,
  });
}