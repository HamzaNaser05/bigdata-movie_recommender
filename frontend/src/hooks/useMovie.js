import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api } from '../api/rest';

export function useMovie(id) {
  return useQuery({
    queryKey: ['movie', id],
    queryFn: ({ signal }) => api.movie(id, { signal }).then((b) => b.data),
    enabled: Boolean(id),
  });
}

export function useSimilarMovies(id) {
  return useQuery({
    queryKey: ['similar', id],
    queryFn: ({ signal }) => api.similar(id, { signal }),
    enabled: Boolean(id),
  });
}

export function useMovieSearch(params) {
  return useQuery({
    queryKey: ['movies', params],
    queryFn: ({ signal }) => api.movies(params, { signal }),
    placeholderData: keepPreviousData,
  });
}
