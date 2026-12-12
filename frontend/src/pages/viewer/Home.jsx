import { useHome } from '../../hooks/useViewer';
import HeroCarousel from '../../components/viewer/Hero';
import { Row, RowSkeleton } from '../../components/viewer/Tiles';

const moreLinkFor = (row) => {
  if (row.genre) return `/movies?genre=${encodeURIComponent(row.genre)}`;
  if (row.id === 'popular') return '/movies';
  return undefined;
};

export default function Home() {
  const { data, error, isLoading } = useHome();

  if (error) {
    return (
      <div className="viewer-page">
        <div className="viewer-error">
          <h2>We can't load movies right now</h2>
          <p>{error.message}</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {isLoading ? <div className="hero hero-empty" /> : <HeroCarousel movies={data.hero} />}
      <div className="rows">
        {isLoading
          ? Array.from({ length: 3 }, (_, i) => <RowSkeleton key={i} />)
          : data.rows.map((row) => (
            <Row key={row.id} title={row.title} subtitle={row.subtitle} movies={row.movies}
              ranked={row.id === 'trending'} moreLink={moreLinkFor(row)} />
          ))}
      </div>
    </>
  );
}
