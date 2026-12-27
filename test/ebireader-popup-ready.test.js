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

import {describe, expect, test, vi} from 'vitest';
import {waitForPopupReady} from '../ext/js/ebireader/host-api.js';

/** @typedef {(message: {action: string}, sender: unknown, callback: (response: unknown) => void) => void} Listener */

describe('waitForPopupReady', () => {
    test('leaves the answers to other messages to whoever they are for', async () => {
        /** @type {Set<Listener>} */
        const listeners = new Set();
        const runtime = /** @type {NonNullable<Parameters<typeof waitForPopupReady>[0]>} */ (/** @type {unknown} */ ({
            onMessage: {
                addListener: (/** @type {Listener} */ listener) => listeners.add(listener),
                removeListener: (/** @type {Listener} */ listener) => listeners.delete(listener),
            },
            sendMessage: vi.fn(),
        }));
        const deliver = (/** @type {string} */ action) => {
            const answer = vi.fn();
            for (const listener of listeners) { listener({action}, null, answer); }
            return answer;
        };

        const ready = waitForPopupReady(runtime);

        expect(deliver('termsFind')).not.toHaveBeenCalled();
        expect(deliver('popupReady')).toHaveBeenCalledWith({});
        await ready;
        expect(listeners.size).toBe(0);
    });
});
