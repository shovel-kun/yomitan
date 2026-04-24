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

import {deferPromise} from '../core/utilities.js';

/**
 * @param {typeof chrome.runtime} runtime
 * @param {string} action
 * @param {unknown} params
 * @returns {Promise<import('core').Response<unknown>>}
 */
function sendBackgroundHostMessage(runtime, action, params) {
    return new Promise((resolve, reject) => {
        /** @param {unknown} response */
        const handleResponse = (response) => {
            const lastError = runtime.lastError;
            if (lastError) {
                reject(new Error(typeof lastError.message === 'string' ? lastError.message : 'Bridge message failed'));
                return;
            }
            const typedResponse = /** @type {import('core').Response<unknown>} */ (/** @type {unknown} */ (response));
            resolve(typedResponse);
        };
        runtime.sendMessage({action, params}, handleResponse);
    });
}

/**
 * @param {typeof chrome.runtime} runtime
 * @returns {Promise<void>}
 */
export async function waitForPopupReady(runtime = chrome.runtime) {
    const {promise, resolve} = /** @type {import('core').DeferredPromiseDetails<void>} */ (deferPromise());
    /** @type {import('extension').ChromeRuntimeOnMessageCallback<import('ebireader-host-api').BridgeReadyApiMessageAny>} */
    const onMessage = ({action}, _sender, callback) => {
        if (action === 'popupReady') {
            resolve();
        }
        callback({});
    };

    runtime.onMessage.addListener(onMessage);
    try {
        void runtime.sendMessage({action: 'popupConnected'});
        await promise;
    } finally {
        runtime.onMessage.removeListener(onMessage);
    }
}

/**
 * @param {typeof chrome.runtime} runtime
 * @param {import('ebireader-host-api').DisplayPopupPositionParams} params
 * @returns {void}
 */
export function sendDisplayPopupPosition(runtime = chrome.runtime, params) {
    void runtime.sendMessage({action: 'displayPopupPosition', params});
}

/**
 * @param {typeof chrome.runtime} runtime
 * @param {import('ebireader-host-api').NativeResolvedLookupParams} params
 * @returns {void}
 */
export function sendNativeResolvedLookup(runtime = chrome.runtime, params) {
    void runtime.sendMessage({action: 'nativeResolvedLookup', params});
}

/**
 * @param {typeof chrome.runtime} runtime
 * @param {import('ebireader-host-api').BackgroundApiParams<'nativeImportDictionary'>} params
 * @returns {Promise<import('core').Response<import('ebireader-host-api').BackgroundApiReturn<'nativeImportDictionary'>>>}
 */
export function sendNativeImportDictionary(runtime = chrome.runtime, params) {
    return /** @type {Promise<import('core').Response<import('ebireader-host-api').BackgroundApiReturn<'nativeImportDictionary'>>>} */ (
        sendBackgroundHostMessage(runtime, 'nativeImportDictionary', params)
    );
}

/**
 * @param {typeof chrome.runtime} runtime
 * @param {import('ebireader-host-api').BackgroundApiParams<'nativeDeleteDictionary'>} params
 * @returns {Promise<void>}
 */
export async function sendNativeDeleteDictionary(runtime = chrome.runtime, params) {
    const response = await sendBackgroundHostMessage(runtime, 'nativeDeleteDictionary', params);
    if (response && typeof response === 'object' && 'error' in response && typeof response.error !== 'undefined') {
        throw new Error('Failed to delete dictionary');
    }
}

/**
 * @param {typeof chrome.runtime} runtime
 * @param {import('ebireader-host-api').BackgroundApiParams<'nativeGetDictionaryCounts'>} params
 * @returns {Promise<import('ebireader-host-api').BackgroundApiReturn<'nativeGetDictionaryCounts'>>}
 */
export async function sendNativeGetDictionaryCounts(runtime = chrome.runtime, params) {
    const response = await sendBackgroundHostMessage(runtime, 'nativeGetDictionaryCounts', params);
    if (response && typeof response === 'object' && 'error' in response && typeof response.error !== 'undefined') {
        throw new Error('Failed to get dictionary counts');
    }
    if (response && typeof response === 'object' && 'result' in response) {
        return /** @type {import('ebireader-host-api').BackgroundApiReturn<'nativeGetDictionaryCounts'>} */ (response.result);
    }
    return /** @type {import('ebireader-host-api').BackgroundApiReturn<'nativeGetDictionaryCounts'>} */ (/** @type {unknown} */ (response));
}
