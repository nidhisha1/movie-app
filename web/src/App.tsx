import { Route, Routes } from 'react-router-dom';
import StartPage from './pages/StartPage';
import ViewerPage from './pages/ViewerPage';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<StartPage />} />
      <Route path="/s/:id" element={<ViewerPage />} />
      <Route path="*" element={<StartPage />} />
    </Routes>
  );
}
