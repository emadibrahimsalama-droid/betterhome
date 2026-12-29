import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { LoginScreen } from './auth/LoginScreen';
import { App } from './App';
import { BRAND } from './brand';
import { registerServiceWorker } from './pwa';

document.title = BRAND.title;
registerServiceWorker();

function Gate() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div id="hs-lock" dir="rtl">
        <div className="card">
          <img src={BRAND.logo} alt={BRAND.logoAlt} />
          <div className="t">{BRAND.title}</div>
          <div className="s">بنجهّز حسابك...</div>
        </div>
      </div>
    );
  }
  return user ? <App /> : <LoginScreen />;
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <AuthProvider>
      <Gate />
    </AuthProvider>
  </StrictMode>,
);
