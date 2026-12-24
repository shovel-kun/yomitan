/*
 * Copyright (C) 2026  Yomitan Authors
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

import {afterEach, describe, expect, test, vi} from 'vitest';
import {AnkiConnect} from '../ext/js/comm/anki-connect.js';
import {parseJson} from '../ext/js/core/json.js';

/**
 * @param {(body: {action: string, params: unknown}, server: ?string) => {ok?: boolean, data: unknown}} answer
 * @returns {AnkiConnect}
 */
function createAnkiConnect(answer) {
    /**
     * @param {string} bodyJson
     * @param {?string} server
     * @returns {Promise<string>}
     */
    const handleAnkiConnectAction = async (bodyJson, server) => {
        const body = /** @type {{action: string, params: unknown}} */ (parseJson(bodyJson));
        const reply = body.action === 'version' ? {data: 6} : answer(body, server);
        return JSON.stringify({ok: true, status: 200, answeredBy: 'AnkiDroid', ...reply});
    };
    vi.stubGlobal('handleAnkiConnectAction', handleAnkiConnectAction);
    const ankiConnect = new AnkiConnect();
    ankiConnect.enabled = true;
    ankiConnect.server = 'http://127.0.0.1:8765';
    return ankiConnect;
}

describe('AnkiConnect through the host', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    test('sends the action and the server address and returns the bare result', async () => {
        const ankiConnect = createAnkiConnect(({action, params}, server) => ({data: [`${action} ${JSON.stringify(params)} ${server}`]}));
        expect(await ankiConnect.getModelFieldNames('Mining')).toStrictEqual(['modelFieldNames {"modelName":"Mining"} http://127.0.0.1:8765']);
        expect(ankiConnect.connectedTo).toBe('AnkiDroid');
    });

    test('shows the words of the host when Anki is out of reach', async () => {
        const ankiConnect = createAnkiConnect(() => ({ok: false, data: {error: 'Anki can\'t be reached.'}}));
        await expect(ankiConnect.getDeckNames()).rejects.toThrow(/^Anki can't be reached\.$/);
    });

    test('recognizes an unsupported action', async () => {
        const ankiConnect = createAnkiConnect(() => ({data: {error: 'unsupported action'}}));
        /** @type {unknown} */
        let error;
        try {
            await ankiConnect.guiEditNote(1);
        } catch (e) {
            error = e;
        }
        expect(ankiConnect.isErrorUnsupportedAction(/** @type {Error} */ (error))).toBe(true);
    });
});
