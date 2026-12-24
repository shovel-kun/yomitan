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

import {fileURLToPath} from 'node:url';
import path from 'path';
import {describe} from 'vitest';
import {getResolvedLookup} from '../ext/js/ebireader/resolved-lookup.js';
import {createTranslatorTest} from './fixtures/translator-test.js';
import {setupStubs} from './utilities/database.js';
import {createFindKanjiOptions, createFindTermsOptions} from './utilities/translator.js';

setupStubs();

const dirname = path.dirname(fileURLToPath(import.meta.url));
const dictionaryName = 'Test Dictionary 2';
const test = await createTranslatorTest(void 0, path.join(dirname, 'data/dictionaries/valid-dictionary1'), dictionaryName);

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
    kanji: {
        type: 'kanji',
        enabledDictionaryMap: [[dictionaryName, {index: 0, alias: dictionaryName}]],
    },
};

describe('getResolvedLookup', () => {
    test('reports the headword and reading of an inflected word', async ({translator, expect}) => {
        const options = createFindTermsOptions(dictionaryName, optionsPresets, 'japanese');
        const {dictionaryEntries} = await translator.findTerms('group', '打ち込んでいる', options);
        expect(getResolvedLookup(dictionaryEntries[0])).toStrictEqual({sourceText: '打ち込んでいる', term: '打ち込む', reading: 'うちこむ'});
    });

    test('reports the headword of a word looked up by its reading', async ({translator, expect}) => {
        const options = createFindTermsOptions(dictionaryName, optionsPresets, 'japanese');
        const {dictionaryEntries} = await translator.findTerms('group', 'うちこむ', options);
        expect(getResolvedLookup(dictionaryEntries[0])).toStrictEqual({sourceText: 'うちこむ', term: '打ち込む', reading: 'うちこむ'});
    });

    test('reports a kanji entry without a reading', async ({translator, expect}) => {
        const dictionaryEntries = await translator.findKanji('打', createFindKanjiOptions(dictionaryName, optionsPresets, 'kanji'));
        expect(getResolvedLookup(dictionaryEntries[0])).toStrictEqual({sourceText: '打', term: '打', reading: ''});
    });

    test('reports nothing when no entry was found', ({expect}) => {
        expect(getResolvedLookup(null)).toBeNull();
    });
});
