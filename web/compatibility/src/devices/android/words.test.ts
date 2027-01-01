import assert from 'node:assert/strict';
import { test } from 'node:test';
import { javaPattern } from './ui.ts';
import { ANDROID, CHROME, holding, javaSaying, MENU, QUESTION, saying, startingWith, type Words } from './words.ts';

test('labels the screens of past runs showed are known, whole', () => {
	const shown: [Words, ...string[]][] = [
		[QUESTION.decline, "Don\u2019t allow", 'Non permettere', 'Mai', 'Chiudi'],
		[QUESTION.goPast, 'OK', 'Continua', 'Capito', 'Ho capito'],
		[MENU.button, 'Customize and control Google Chrome', 'Personalizza e controlla Google Chrome', 'Menu', 'Altre opzioni', 'Menu della pagina con funzioni di condivisione, traduzione e altro'],
		[MENU.settings, 'Settings', 'Impostazioni'],
		[MENU.desktopSite, 'Desktop site', 'Sito desktop'],
		[CHROME.zoom, 'Zoom'],
		[CHROME.barToBottom, 'Sposta la barra degli indirizzi in basso'],
		[ANDROID.darkTheme, 'Tema scuro'],
		[ANDROID.wait, 'Wait', 'Attendi'],
		[ANDROID.closeApp, 'Close app', 'Chiudi app']
	];
	for (const [entry, ...labels] of shown)
		for (const label of labels) {
			assert.match(label, saying(entry));
			assert.match(label, javaPattern(javaSaying(entry)), "UiAutomator's way");
		}
});

test('a word is a whole label, a part of a text or its start, as it is asked', () => {
	assert.doesNotMatch('Chiudi scheda', saying(QUESTION.decline));
	assert.match("L'app Avvio app Pixel non risponde", holding(ANDROID.notResponding));
	assert.match('Attiva Richiedi sito desktop', startingWith(CHROME.turnOn));
	assert.match('Turn on Request desktop site', startingWith(CHROME.turnOn));
	assert.doesNotMatch('Attivazione del sito', startingWith(CHROME.turnOn));
	assert.doesNotMatch('Disattiva Richiedi sito desktop', startingWith(CHROME.turnOn));
});
