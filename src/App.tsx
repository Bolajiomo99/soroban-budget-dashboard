import { useState } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import ErrorBoundary from './components/ErrorBoundary';
import NewVersionNotice from './components/NewVersionNotice';
import SiteFooter from './components/SiteFooter';
import Dashboard from './pages/Dashboard';
import type { StoredItem } from './browserStorage';
import type { SourceKind } from './problemReport';
import { I18nProvider } from './i18n';

function App() {
  // The footer stays when the page fails, so the page tells it what kind of source is loaded.
  const [sourceKind, setSourceKind] = useState<SourceKind>('sample');
  const [cleared, setCleared] = useState<StoredItem[] | null>(null);
  // Deleting what is stored starts the page again: a setting still in memory would be saved again.
  const [visit, setVisit] = useState(0);
  const onCleared = (items: StoredItem[]) => {
    setCleared(items);
    setVisit(n => n + 1);
  };

  return (
    <I18nProvider key={visit}>
      <NewVersionNotice />
      <ErrorBoundary level="page">
        <Router>
          <Routes>
            <Route path="/" element={<Dashboard onSourceKind={setSourceKind} />} />
          </Routes>
        </Router>
      </ErrorBoundary>
      <SiteFooter source={sourceKind} cleared={cleared} onCleared={onCleared} />
    </I18nProvider>
  );
}

export default App;
