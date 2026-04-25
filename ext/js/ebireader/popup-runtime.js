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

import {chrome} from '../chrome-mock.js';
import {sendDisplayPopupPosition, waitForPopupReady} from './host-api.js';

/**
 * @returns {Promise<void>}
 */
export async function connectEmbeddedPopup() {
    await waitForPopupReady(chrome.runtime);
}

/**
 * @template {import('display').DirectApiNames} TName
 * @param {import('display').DirectApiMessage<TName>} message
 * @returns {Promise<import('display').DirectApiReturn<TName>>}
 */
export async function invokeEmbeddedPopupDirectApi(message) {
    return chrome.runtime.sendMessage({
        action: 'displayPopupMessage1',
        params: message,
    });
}

/**
 * @param {import('ebireader-host-api').DisplayPopupPositionParams} params
 * @returns {void}
 */
export function updateEmbeddedPopupPosition(params) {
    sendDisplayPopupPosition(chrome.runtime, params);
}
