// `ctx.i18n` with the real texts of an app, for tests that build their own ctx.
import { createEventBus } from '../../src/kernel/bus.js';
import { createLogger } from '../../src/kernel/logger.js';
import { createI18n } from '../../src/services/i18n/i18n.js';

/** @param {string} app folder in src/apps, or 'system' for the system texts @param {'en' | 'de'} [locale] */
export async function appI18n(app, locale = 'en') {
  const i18n = createI18n({ bus: createEventBus(), log: createLogger().child('i18n'), locale });
  const messages =
    app === 'system'
      ? { en: () => import('../../src/i18n/en.json'), de: () => import('../../src/i18n/de.json') }
      : (await import(`../../src/apps/${app}/manifest.js`)).default.messages;
  i18n.register(app, messages);
  await i18n.load(app);
  return i18n.scoped(app);
}
