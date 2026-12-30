import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { LoginScreen } from './auth/LoginScreen';
import { App } from './App';
import { BRAND } from './brand';
import { registerServiceWorker } from './pwa';

document.title = BRAND.title;

// The icon and the install manifest belong to the edition, and they have to be
// right before the first paint: the login screen is the first thing anyone sees.
(function setEditionHead() {
  const set = (selector: string, attrs: Record<string, string>, tag = 'link') => {
    let el = document.head.querySelector(selector) as HTMLLinkElement | null;
    if (!el) {
      el = document.createElement(tag) as HTMLLinkElement;
      document.head.appendChild(el);
    }
    Object.entries(attrs).forEach(([key, value]) => el!.setAttribute(key, value));
  };
  // BRAND already carries the base path for every asset it names
  set('link[rel="icon"]', { rel: 'icon', type: 'image/png', href: BRAND.icons.favicon });
  set('link[rel="apple-touch-icon"]', { rel: 'apple-touch-icon', href: BRAND.icons.appleTouch });
  set('link[rel="manifest"]', { rel: 'manifest', href: import.meta.env.BASE_URL + BRAND.manifest });
})();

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
