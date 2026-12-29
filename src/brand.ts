// Branding for the two editions of the app: his own copy and the gift copy.
// One codebase, one build, one deployment; the edition is a build-time switch
// (VITE_APP_EDITION=gift) so nothing about the app's behaviour changes.
import { LOGO_DATA_URI } from './lib/logo';
import { LOGO_GIFT_DATA_URI } from './lib/logo-gift';
import { ICON_DATA_URI } from './lib/icon';

export type Edition = 'personal' | 'gift';

const edition: Edition = import.meta.env.VITE_APP_EDITION === 'gift' ? 'gift' : 'personal';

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
        logo: LOGO_GIFT_DATA_URI,
        logoAlt: 'EI',
      }
    : {
        ...common,
        edition,
        title: 'برنامج الحصر الشامل',
        owner: 'مهندس/ عماد ابراهيم سلامه',
        company: 'خاص بشركة المباني للمقاولات',
        logo: LOGO_DATA_URI,
        logoAlt: 'Almabani',
      };

export const ICON = ICON_DATA_URI;
