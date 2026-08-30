import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { loadLocaleMessages } from '../i18n';

// Словари грузятся лениво (5-1): I18nProvider догружает ru/zh асинхронно.
// Тесты рендерят <I18nProvider initialLocale="ru"> и ждут русский текст на
// ПЕРВОМ рендере — прогреваем module-кэш словарей до старта тестов, тогда
// провайдер берёт словарь синхронно, как после загрузки в бою.
await Promise.all([loadLocaleMessages('ru'), loadLocaleMessages('zh')]);

afterEach(() => cleanup());
