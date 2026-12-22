import { useState } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Dashboard from './pages/Dashboard';
import ErrorBoundary from './components/ErrorBoundary';
import Footer from './components/Footer';
import type { StoredItem } from './browserStorage';
import { I18nProvider } from './i18n';

function App() {
  const [cleared, setCleared] = useState<StoredItem[] | null>(null);
  // Deleting what is stored starts the page again: a setting still in memory would be saved again.
  const [visit, setVisit] = useState(0);
  const onCleared = (items: StoredItem[]) => {
    setCleared(items);
    setVisit(n => n + 1);
  };

  return (
    <I18nProvider key={visit}>
      <ErrorBoundary level="page">
        <Router>
          <Routes>
            <Route path="/" element={<Dashboard />} />
          </Routes>
        </Router>
      </ErrorBoundary>
      <Footer cleared={cleared} onCleared={onCleared} />
    </I18nProvider>
  );
}

export default App;
