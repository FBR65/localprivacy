/**
 * KoliBri (Public UI) einmal registrieren, dann die Anwendung starten.
 *
 * Reihenfolge ist wichtig: erst `register(theme, loader)`, dann das UI-Modul
 * laden. Sonst werden Properties an noch nicht definierte Custom Elements
 * gesetzt und gehen verloren.
 */
import { register } from '@public-ui/components';
import { defineCustomElements } from '@public-ui/components/loader';
import { DEFAULT } from '@public-ui/theme-default';

await register(DEFAULT, defineCustomElements);

await import('./ui/app.js');
