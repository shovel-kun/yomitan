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


import {describe, vi} from 'vitest';
import {chrome} from '../ext/js/chrome-mock.js';
import {parseJson} from '../ext/js/core/json.js';
import {installEmbeddedClientRuntime, RuntimeRole} from '../ext/js/ebireader/bootstrap.js';
import {handleNativeAddLookupNote} from '../ext/js/ebireader/host-api.js';
import {createDomTest} from './fixtures/dom-test.js';

const test = createDomTest();

describe('handleNativeAddLookupNote', () => {
    test('answers a request of the app with its id', async ({window, expect}) => {
        /** @type {Promise<string>} */
        const answer = new Promise((resolve) => {
            /**
             * @param {string} _name
             * @param {string} payload
             */
            const callNative = (_name, payload) => { resolve(payload); };
            Object.assign(window, {kmpJsBridge: {callNative}});
        });
        const {dispose} = installEmbeddedClientRuntime(RuntimeRole.popup, chrome.runtime);
        const addLookupNote = vi.fn().mockResolvedValue({status: 'failed', message: '100% 失敗'});
        handleNativeAddLookupNote(chrome.runtime, addLookupNote);

        const details = {term: '読む', reading: 'よむ', sourceText: '読んだ', sentence: "本を\n'読んだ' 100%", sentenceOffset: 4};
        const message = {message: {action: 'nativeAddLookupNote', params: {...details, requestId: 7}}, sender: {id: 1}};
        // The way YomitanBridge.kt delivers a message
        window.onNativeMessage?.(encodeURI(JSON.stringify(message)).replaceAll('\'', '%27'));

        const payload = /** @type {unknown} */ (parseJson(await answer));
        expect(addLookupNote).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(details));
        expect(payload).toMatchObject({
            message: {action: 'nativeLookupNoteResult', params: {requestId: 7, status: 'failed', message: '100% 失敗'}},
            sender: {id: 2},
        });
        dispose();
    });
});
