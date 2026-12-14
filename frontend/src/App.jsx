import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { RequirePersona, usePersona } from './persona/PersonaContext';
import ProfilePicker from './pages/ProfilePicker';
import ViewerLayout from './layouts/ViewerLayout';
import AdminLayout from './layouts/AdminLayout';
import Home from './pages/viewer/Home';
import Browse from './pages/viewer/Browse';
import Search from './pages/viewer/Search';
import Title from './pages/viewer/Title';
import Dashboard from './pages/admin/Dashboard';
import Live from './pages/admin/Live';
import Analytics from './pages/admin/Analytics';
import Benchmarks from './pages/admin/Benchmarks';
import Catalog from './pages/admin/Catalog';
import AdminMovieDetail from './pages/admin/MovieDetail';
import KafkaMonitor from './pages/admin/KafkaMonitor';

function NotFound() {
    return (
        <div className="viewer-page">
            <h1>Page not found</h1>
            <Link to="/" className="btn btn-light">Back to home</Link>
        </div>
    );
}

// Viewer pages are open to both personas.
function ViewerGate({ children }) {
    const { persona } = usePersona();
    return persona ? children : <Navigate to="/profiles" replace />;
}

export default function App() {
    return (
        <Routes>
            <Route path="/profiles" element={<ProfilePicker />} />

            <Route element={<ViewerGate><ViewerLayout /></ViewerGate>}>
                <Route index element={<Home />} />
                <Route path="movies" element={<Browse />} />
                <Route path="search" element={<Search />} />
                <Route path="title/:id" element={<Title />} />
                <Route path="*" element={<NotFound />} />
            </Route>

            <Route path="/admin" element={<RequirePersona persona="admin"><AdminLayout /></RequirePersona>}>
                <Route index element={<Dashboard />} />
                <Route path="live" element={<Live />} />
                <Route path="kafka" element={<KafkaMonitor />} />
                <Route path="analytics" element={<Analytics />} />
                <Route path="benchmarks" element={<Benchmarks />} />
                <Route path="catalog" element={<Catalog />} />
                <Route path="movies/:id" element={<AdminMovieDetail />} />
            </Route>
        </Routes>
    );
}