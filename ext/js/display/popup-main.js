/*
 * Copyright (C) 2023-2026  Yomitan Authors
 * Copyright (C) 2020-2022  Yomichan Authors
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

import {Application} from '../application.js';
import {installEmbeddedClientRuntime, RuntimeRole} from '../ebireader/bootstrap.js';
import {sendNativeResolvedLookup} from '../ebireader/host-api.js';
import {DocumentFocusController} from '../dom/document-focus-controller.js';
import {HotkeyHandler} from '../input/hotkey-handler.js';
import {DisplayAnki} from './display-anki.js';
import {DisplayAudio} from './display-audio.js';
import {DisplayProfileSelection} from './display-profile-selection.js';
import {DisplayResizer} from './display-resizer.js';
import {Display} from './display.js';
import {chrome} from '../chrome-mock.js';

installEmbeddedClientRuntime(RuntimeRole.popup, chrome.runtime);
applyLookupOrigin();
let pendingNativeLookupRequestId = getRequestIdFromLocation();

/**
 * @returns {number|null}
 */
function getRequestIdFromLocation() {
    const requestId = new URLSearchParams(window.location.search).get('request_id');
    if (requestId === null) { return null; }
    const parsed = Number.parseInt(requestId, 10);
    return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The reader sends the manga's title and the chapter's web address along with a lookup. Yomitan expects them in the
 * history state, or in `document.title` for lookups made inside the popup.
 */
function applyLookupOrigin() {
    if (history.state !== null) { return; }
    const params = new URLSearchParams(window.location.search);
    const documentTitle = params.get('origin_title');
    if (documentTitle === null) { return; }
    document.title = documentTitle;
    history.replaceState({id: null, state: {documentTitle, url: params.get('origin_url') ?? ''}}, '');
}

/** */
function updatePendingLookupRequestId() {
    pendingNativeLookupRequestId = getRequestIdFromLocation();
}

/**
 * @param {Display} display
 * @returns {string|null}
 */
function getResolvedLookupSourceText(display) {
    const dictionaryEntry = display.dictionaryEntries[display.selectedIndex] ?? display.dictionaryEntries[0] ?? null;
    if (dictionaryEntry === null) { return null; }

    if (dictionaryEntry.type === 'kanji') {
        return typeof dictionaryEntry.character === 'string' && dictionaryEntry.character.length > 0 ? dictionaryEntry.character : null;
    }

    if (dictionaryEntry.type !== 'term' || !Array.isArray(dictionaryEntry.headwords)) {
        return null;
    }

    for (const headword of dictionaryEntry.headwords) {
        if (!Array.isArray(headword.sources)) { continue; }
        for (const source of headword.sources) {
            if (!source?.isPrimary) { continue; }
            return typeof source.originalText === 'string' && source.originalText.length > 0 ? source.originalText : null;
        }
    }

    return null;
}

window.addEventListener('popstate', applyLookupOrigin);
window.addEventListener('popstate', updatePendingLookupRequestId);

await Application.main(true, async (application) => {
    const documentFocusController = new DocumentFocusController();
    documentFocusController.prepare();

    const hotkeyHandler = new HotkeyHandler();
    hotkeyHandler.prepare(application.crossFrame);

    const display = new Display(application, 'popup', documentFocusController, hotkeyHandler);
    await display.prepare();

    const displayAudio = new DisplayAudio(display);
    displayAudio.prepare();

    const displayAnki = new DisplayAnki(display, displayAudio);
    displayAnki.prepare();

    const displayProfileSelection = new DisplayProfileSelection(display);
    void displayProfileSelection.prepare();

    const displayResizer = new DisplayResizer(display);
    displayResizer.prepare();

    display.on('contentUpdateComplete', () => {
        const requestId = pendingNativeLookupRequestId;
        if (requestId === null) { return; }

        pendingNativeLookupRequestId = null;
        sendNativeResolvedLookup(chrome.runtime, {
            requestId,
            sourceText: getResolvedLookupSourceText(display),
        });
    });
    display.initializeState();

    document.documentElement.dataset.loaded = 'true';
});
