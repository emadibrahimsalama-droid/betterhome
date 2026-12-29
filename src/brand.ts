// Branding for the two editions of the app: his own copy and the gift copy.
// One codebase, one build, one deployment; the edition is a build-time switch
// (VITE_APP_EDITION=gift) so nothing about the app's behaviour changes.
import { ICON_DATA_URI } from './lib/icon';

export type Edition = 'personal' | 'gift';

const edition: Edition = import.meta.env.VITE_APP_EDITION === 'gift' ? 'gift' : 'personal';

// The logos are plain files under public/brand: inlined as base64 they added
// 260 KB to the bundle, which the phone had to download before the first screen.
const asset = (file: string) => `${import.meta.env.BASE_URL}brand/${file}`;

const common = {
  version: '2.0.0',
  ownerPhone: '+201067901050',
};

export const BRAND =
  edition === 'gift'
    ? {
        ...common,
        edition,
        title: 'حصر شامل - هدية',
        owner: 'إهداء من المهندس عماد ابراهيم سلامه',
        company: 'برنامج الحصر الشامل',
        logo: asset('logo-gift.png'),
        logoAlt: 'EI',
      }
    : {
        ...common,
        edition,
        title: 'برنامج الحصر الشامل',
        owner: 'مهندس/ عماد ابراهيم سلامه',
        company: 'خاص بشركة المباني للمقاولات',
        logo: asset('logo.png'),
        logoAlt: 'Almabani',
      };

export const ICON = ICON_DATA_URI;
