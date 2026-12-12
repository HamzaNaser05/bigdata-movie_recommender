import { useEffect, useState } from 'react';
import { useInfiniteQuery, useQuery, keepPreviousData } from '@tanstack/react-query';
import { api } from '../api/rest';

export function useHome() {
  return useQuery({
    queryKey: ['home'],
    queryFn: ({ signal }) => api.home({ signal }).then((b) => b.data),
    staleTime: 60_000,
  });
}

export function useDebounced(value, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export function useTagSuggestions(q) {
  return useQuery({
    queryKey: ['tags', q],
    queryFn: ({ signal }) => api.tags(q, { signal }).then((b) => b.data),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });
}

export function useCastSuggestions(q) {
  return useQuery({
    queryKey: ['cast', q],
    queryFn: ({ signal }) => api.cast(q, { signal }).then((b) => b.data),
    enabled: q.trim().length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });
}

// "Load more" pages of movies for the viewer grids.
export function useMovieGrid(params, { enabled = true, pageSize = 24 } = {}) {
  return useInfiniteQuery({
    queryKey: ['movie-grid', params, pageSize],
    queryFn: ({ pageParam, signal }) => api.movies({ ...params, page: pageParam, limit: pageSize }, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.meta.page < Math.min(last.meta.totalPages, 1000) ? last.meta.page + 1 : undefined),
    enabled,
  });
}
