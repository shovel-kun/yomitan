/*
 * Copyright (C) 2023-2026  Yomitan Authors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */


/* eslint-disable no-underscore-dangle */

import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import path from 'path';
import {describe, vi} from 'vitest';
import {AnkiNoteBuilder} from '../ext/js/data/anki-note-builder.js';
import {DisplayAnki} from '../ext/js/display/display-anki.js';
import {DisplayAudio} from '../ext/js/display/display-audio.js';
import {Display} from '../ext/js/display/display.js';
import {DocumentFocusController} from '../ext/js/dom/document-focus-controller.js';
import {HotkeyHandler} from '../ext/js/input/hotkey-handler.js';
import {getLanguageSummaries} from '../ext/js/language/languages.js';
import {AnkiTemplateRenderer} from '../ext/js/templates/anki-template-renderer.js';
import {createTranslatorTest} from './fixtures/translator-test.js';
import {setupStubs} from './utilities/database.js';
import {createFindTermsOptions} from './utilities/translator.js';

setupStubs();

const dirname = path.dirname(fileURLToPath(import.meta.url));
const dictionaryName = 'Test Dictionary 2';
const test = await createTranslatorTest('ext/popup.html', path.join(dirname, 'data/dictionaries/valid-dictionary1'), dictionaryName);
const template = fs.readFileSync(path.join(dirname, '../ext/data/templates/default-anki-field-templates.handlebars'), {encoding: 'utf8'});

/** @type {import('test/translator').OptionsPresetObject} */
const optionsPresets = {
    japanese: {
        type: 'terms',
        matchType: 'exact',
        deinflect: true,
        primaryReading: '',
        mainDictionary: dictionaryName,
        removeNonJapaneseCharacters: false,
        language: 'ja',
        enabledDictionaryMap: [[dictionaryName, {index: 0, alias: dictionaryName, allowSecondarySearches: false, partsOfSpeechFilter: true, useDeinflections: true}]],
    },
};

/** @type {import('ebireader-host-api').LookupNoteDetails} */
const lookup = {
    term: '打ち込む',
    reading: 'うちこむ',
    sourceText: '打ち込んでいる',
    sentence: '打ち込んでいる。\n今も打ち込んでいる',
    sentenceOffset: 11,
    documentTitle: '吾輩は猫 - 第1話',
    url: 'https://example.com/cat/1',
};

/**
 * @param {import('settings').AnkiCardFormatType} type
 * @param {string} deck
 * @returns {import('settings').AnkiCardFormat}
 */
function createCardFormat(type, deck) {
    const fields = Object.fromEntries([
        ['Word', '{expression}'],
        ['Reading', '{furigana-plain}'],
        ['Meaning', '{glossary}'],
        ['Sentence', '{cloze-prefix}<b>{cloze-body}</b>{cloze-suffix}'],
        ['SentenceFurigana', '{sentence-furigana-plain}'],
        ['Audio', '{audio}'],
        ['Rest', '{url}{document-title}{popup-selection-text}'],
    ].map(([name, value]) => [name, {value, overwriteMode: /** @type {const} */ ('coalesce')}]));
    return {type, name: type, deck, model: 'Mining', fields, icon: 'big-circle'};
}

/**
 * @param {import('../ext/js/language/translator.js').Translator} translator
 * @returns {Promise<{api: Record<string, import('vitest').Mock>, display: Display, displayAnki: DisplayAnki, options: {anki: {enable: boolean}}}>}
 */
async function createDisplayAnki(translator) {
    const api = {
        getAnkiConnectVersion: vi.fn().mockResolvedValue(6),
        getAnkiNoteInfo: vi.fn().mockResolvedValue([{canAdd: true, valid: true, noteIds: null}]),
        addAnkiNote: vi.fn().mockResolvedValue(1),
        suspendAnkiCardsForNote: vi.fn().mockRejectedValue(new Error('Not suspended')),
        injectAnkiNoteMedia: vi.fn().mockResolvedValue({audioFileName: 'word.mp3', dictionaryMedia: [], errors: []}),
        parseText: vi.fn().mockResolvedValue([{id: 'scan', source: 'scanning-parser', dictionary: null, content: [[{text: '打', reading: 'う'}]]}]),
        termsFind: vi.fn((/** @type {string} */ text) => translator.findTerms('group', text, createFindTermsOptions(dictionaryName, optionsPresets, 'japanese'))),
        kanjiFind: vi.fn().mockResolvedValue([]),
    };
    const application = /** @type {import('../ext/js/application.js').Application} */ (/** @type {unknown} */ ({api, tabId: 1, frameId: 1}));
    const display = new Display(application, 'popup', new DocumentFocusController(), new HotkeyHandler());
    const options = {anki: {enable: true}, general: {language: 'ja'}};
    display._languageSummaries = getLanguageSummaries();
    display._options = /** @type {import('settings').ProfileOptions} */ (/** @type {unknown} */ (options));
    vi.spyOn(display, 'updateOptions').mockResolvedValue();

    const displayAnki = new DisplayAnki(display, new DisplayAudio(display));
    const renderer = new AnkiTemplateRenderer(document, window);
    await renderer.prepare();
    displayAnki._ankiNoteBuilder = new AnkiNoteBuilder(application.api, renderer.templateRenderer);
    displayAnki._ankiFieldTemplates = template;
    displayAnki._cardFormats = [createCardFormat('kanji', 'Kanji'), createCardFormat('term', ''), createCardFormat('term', 'Japanese')];
    return {api, display, displayAnki, options};
}

describe('DisplayAnki.addLookupNote', () => {
    test('adds the note that the popup makes for the same lookup', async ({window, translator, expect}) => {
        void window;
        const {api, display, displayAnki} = await createDisplayAnki(translator);

        await expect(displayAnki.addLookupNote(lookup)).resolves.toStrictEqual({status: 'added', message: null});

        display._query = lookup.sourceText;
        display._fullQuery = lookup.sentence;
        display._queryOffset = lookup.sentenceOffset;
        // The reader sends these along with a lookup
        vi.spyOn(display.history, 'state', 'get').mockReturnValue({documentTitle: lookup.documentTitle, url: lookup.url});
        displayAnki._noteContext = displayAnki._getNoteContext();
        const [dictionaryEntry] = await display.findDictionaryEntries(lookup.sourceText);
        const {requirements} = await displayAnki._createNote(dictionaryEntry, 2, []);
        const {note, errors} = await displayAnki._createNote(dictionaryEntry, 2, requirements);
        expect(errors).toStrictEqual([]);
        expect(api.addAnkiNote).toHaveBeenCalledExactlyOnceWith(note);
        expect(note.deckName).toBe('Japanese');
        expect(note.fields).toMatchObject({
            Word: '打ち込む',
            Sentence: '打ち込んでいる。\n今も<b>打ち込んでいる</b>',
            SentenceFurigana: '打[う]',
            Audio: '[sound:word.mp3]',
            Rest: '<a href="https://example.com/cat/1">https://example.com/cat/1</a>吾輩は猫 - 第1話',
        });
    });

    test('leaves out where the word was read when that is not known', async ({window, translator, expect}) => {
        void window;
        const {api, displayAnki} = await createDisplayAnki(translator);

        await displayAnki.addLookupNote({...lookup, documentTitle: '', url: ''});

        const [[{fields}]] = api.addAnkiNote.mock.calls;
        expect(fields.Rest).toBe('<a href=""></a>');
    });

    test('does not add a note for a word that has one', async ({window, translator, expect}) => {
        void window;
        const {api, displayAnki} = await createDisplayAnki(translator);
        api.getAnkiNoteInfo.mockResolvedValue([{canAdd: true, valid: true, noteIds: [5]}]);

        await expect(displayAnki.addLookupNote(lookup)).resolves.toStrictEqual({status: 'duplicate', message: null});
        expect(api.addAnkiNote).not.toHaveBeenCalled();
        expect(api.injectAnkiNoteMedia).not.toHaveBeenCalled();
    });

    test('reports a note as added when suspending its card fails', async ({window, translator, expect}) => {
        void window;
        const {api, displayAnki} = await createDisplayAnki(translator);
        displayAnki._suspendNewCards = true;

        await expect(displayAnki.addLookupNote(lookup)).resolves.toStrictEqual({status: 'added', message: null});
        expect(api.suspendAnkiCardsForNote).toHaveBeenCalledOnce();
    });

    test('says why no note was added', async ({window, translator, expect}) => {
        void window;
        const {api, displayAnki, options} = await createDisplayAnki(translator);

        await expect(displayAnki.addLookupNote({...lookup, reading: 'だこむ'})).resolves.toStrictEqual({status: 'noEntry', message: null});

        api.addAnkiNote.mockRejectedValueOnce(new Error('deck was not found'));
        await expect(displayAnki.addLookupNote(lookup)).resolves.toStrictEqual({status: 'failed', message: 'deck was not found'});

        displayAnki._cardFormats = [createCardFormat('term', '')];
        await expect(displayAnki.addLookupNote(lookup)).resolves.toStrictEqual({status: 'noCardFormat', message: null});

        api.getAnkiConnectVersion.mockRejectedValueOnce(new Error('Anki connection failure'));
        await expect(displayAnki.addLookupNote(lookup)).resolves.toStrictEqual({status: 'ankiUnavailable', message: 'Anki connection failure'});

        options.anki.enable = false;
        await expect(displayAnki.addLookupNote(lookup)).resolves.toStrictEqual({status: 'ankiDisabled', message: null});
    });
});

/* eslint-enable no-underscore-dangle */
