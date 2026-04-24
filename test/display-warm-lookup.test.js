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

import {describe, expect, vi} from 'vitest';
import {Display} from '../ext/js/display/display.js';
import {DocumentFocusController} from '../ext/js/dom/document-focus-controller.js';
import {HotkeyHandler} from '../ext/js/input/hotkey-handler.js';
import {createDomTest} from './fixtures/dom-test.js';

const domTest = createDomTest('ext/search.html');

/**
 * @returns {Display}
 */
function createDisplay() {
    const application = /** @type {import('../ext/js/application.js').Application} */ (/** @type {unknown} */ ({
        api: {},
        tabId: 1,
        frameId: 1,
        crossFrame: {
            invoke: vi.fn(),
            invokeTab: vi.fn(),
        },
        triggerClosePopups: vi.fn(),
        webExtension: {
            unloaded: false,
        },
    }));
    return new Display(application, 'search', new DocumentFocusController(), new HotkeyHandler());
}

/**
 * @param {Display} display
 */
function configureWarmLookupDisplay(display) {
    const optionsContext = /** @type {import('settings').OptionsContext} */ (/** @type {unknown} */ ({
        current: true,
        depth: 0,
        url: 'https://example.com/source',
    }));
    display._options = /** @type {import('settings').ProfileOptions} */ (/** @type {unknown} */ ({
        dictionaries: [{enabled: true}],
        general: {stickySearchHeader: false},
    }));
    display._optionsContext = optionsContext;
    display._optionsContextKey = display._serializeOptionsContext(optionsContext);
    display._contentManager.executeMediaRequests = vi.fn();
    display._displayGenerator.createTermEntry = vi.fn(() => {
        const entry = document.createElement('div');
        entry.className = 'entry';
        return entry;
    });
    display._displayGenerator.createKanjiEntry = vi.fn(() => {
        const entry = document.createElement('div');
        entry.className = 'entry';
        return entry;
    });
}

describe('Display warm lookup path', () => {
    domTest('caches repeated warm lookups for identical inputs', async ({window}) => {
        const display = createDisplay();
        configureWarmLookupDisplay(display);

        const dictionaryEntries = /** @type {import('dictionary').DictionaryEntry[]} */ ([
            /** @type {import('dictionary').DictionaryEntry} */ (/** @type {unknown} */ ({type: 'term'})),
        ]);
        const findDictionaryEntriesSpy = vi.spyOn(display, '_findDictionaryEntries').mockResolvedValue(dictionaryEntries);
        const optionsContext = display.getOptionsContext();
        const url = '?type=terms&query=%E7%8C%AB';
        const state = {
            focusEntry: 0,
            optionsContext,
            sentence: {text: '猫', offset: 0},
            url,
            documentTitle: 'Example',
        };

        display._history.replaceState(state, {contentOrigin: display.getContentOrigin()}, url);
        await display._onStateChanged();

        display._history.replaceState(state, {contentOrigin: display.getContentOrigin()}, url);
        await display._onStateChanged();

        expect(window.document.querySelectorAll('#dictionary-entries .entry')).toHaveLength(1);
        expect(findDictionaryEntriesSpy).toHaveBeenCalledTimes(1);
        expect(display._lookupResultCache.size).toBe(1);
    });

    domTest('separates warm lookup cache keys by full query context', ({window}) => {
        void window;
        const display = createDisplay();
        configureWarmLookupDisplay(display);

        const optionsContext = display.getOptionsContext();
        const cacheKeyA = display._createLookupResultCacheKey({
            type: 'terms',
            query: '猫',
            queryFull: '黒猫',
            queryOffset: 1,
            primaryReading: '',
            wildcardsEnabled: true,
            optionsContext,
        });
        const cacheKeyB = display._createLookupResultCacheKey({
            type: 'terms',
            query: '猫',
            queryFull: '山猫',
            queryOffset: 1,
            primaryReading: '',
            wildcardsEnabled: true,
            optionsContext,
        });

        expect(cacheKeyA).not.toBe(cacheKeyB);
    });

    domTest('routes entry interactions through a single container listener', ({window}) => {
        const display = createDisplay();

        const entry = document.createElement('div');
        entry.className = 'entry';
        entry.dataset.index = '0';

        const entryText = document.createElement('span');
        entryText.className = 'entry-text';
        entry.appendChild(entryText);

        const tag = document.createElement('button');
        tag.className = 'tag-label';
        const tagContent = document.createElement('span');
        tagContent.className = 'tag-label-content';
        tag.appendChild(tagContent);
        entry.appendChild(tag);

        const inflection = document.createElement('span');
        inflection.className = 'inflection';
        inflection.dataset.reason = 'past';
        inflection.title = 'Past tense';
        entry.appendChild(inflection);

        const kanjiLink = document.createElement('a');
        kanjiLink.className = 'headword-kanji-link';
        kanjiLink.textContent = '猫';
        entry.appendChild(kanjiLink);

        const menuButton = document.createElement('button');
        menuButton.className = 'action-button';
        menuButton.dataset.action = 'menu';
        entry.appendChild(menuButton);

        display._container.appendChild(entry);
        display._dictionaryEntryNodes = [entry];
        display._dictionaryEntries = /** @type {import('dictionary').DictionaryEntry[]} */ ([
            /** @type {import('dictionary').DictionaryEntry} */ (/** @type {unknown} */ ({type: 'term'})),
        ]);

        const entrySetCurrentSpy = vi.spyOn(display, '_entrySetCurrent').mockImplementation(() => {});
        const showTagSpy = vi.spyOn(display, '_showTagNotification').mockImplementation(() => {});
        const showInflectionSpy = vi.spyOn(display, '_showInflectionNotification').mockImplementation(() => {});
        const kanjiLookupSpy = vi.spyOn(display, '_onKanjiLookup').mockResolvedValue();
        const menuClickSpy = vi.spyOn(display, '_onMenuButtonClick').mockImplementation(() => {});

        display._registerEntryInteractionEventListeners();
        display._registerEntryInteractionEventListeners();

        tagContent.dispatchEvent(new window.MouseEvent('click', {bubbles: true, button: 0}));
        inflection.dispatchEvent(new window.MouseEvent('click', {bubbles: true, button: 0}));
        kanjiLink.dispatchEvent(new window.MouseEvent('click', {bubbles: true, button: 0}));
        menuButton.dispatchEvent(new window.MouseEvent('click', {bubbles: true, button: 0}));
        entryText.dispatchEvent(new window.MouseEvent('click', {bubbles: true, button: 0}));

        expect(display._eventListeners.size).toBe(1);
        expect(showTagSpy).toHaveBeenCalledWith(tag);
        expect(showInflectionSpy).toHaveBeenCalledWith(inflection);
        expect(kanjiLookupSpy).toHaveBeenCalledTimes(1);
        expect(kanjiLookupSpy.mock.calls[0][1]).toBe(kanjiLink);
        expect(menuClickSpy).toHaveBeenCalledTimes(1);
        expect(menuClickSpy.mock.calls[0][1]).toBe(menuButton);
        expect(entrySetCurrentSpy).toHaveBeenCalledWith(0);
    });
});
/* eslint-enable no-underscore-dangle */
