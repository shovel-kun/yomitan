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
import {parseJson} from '../core/json.js';

/**
 * @param {typeof chrome.runtime} runtime
 * @param {(response: unknown) => void} callback
 * @param {unknown} payload
 * @returns {void}
 */
function sendRuntimeMessage(runtime, callback, payload) {
    runtime.sendMessage(payload, callback);
}

/**
 * @param {typeof chrome.runtime} runtime
 * @param {unknown} payload
 * @returns {Promise<import('core').Response<unknown>>}
 */
function sendRuntimeMessagePromise(runtime, payload) {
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
        sendRuntimeMessage(runtime, handleResponse, payload);
    });
}

/**
 * @param {typeof chrome.runtime} runtime
 * @param {string} action
 * @param {unknown} params
 * @returns {Promise<import('core').Response<unknown>>}
 */
function sendBackgroundHostMessage(runtime, action, params) {
    return sendRuntimeMessagePromise(runtime, {action, params});
}

/**
 * @param {typeof chrome.runtime} runtime
 * @param {import('ebireader-host-api').BridgeApiNames} action
 * @param {unknown} params
 * @returns {Promise<import('core').Response<unknown>>}
 */
function sendBridgeMessage(runtime, action, params) {
    return sendRuntimeMessagePromise(runtime, typeof params === 'undefined' ? {action} : {action, params});
}

/**
 * @param {typeof chrome.runtime} runtime
 * @returns {Promise<void>}
 */
export async function waitForPopupReady(runtime = chrome.runtime) {
    const {promise, resolve} = /** @type {import('core').DeferredPromiseDetails<void>} */ (deferPromise());
    /** @type {import('extension').ChromeRuntimeOnMessageCallback<import('ebireader-host-api').BridgeReadyApiMessageAny>} */
    const onMessage = ({action}, _sender, callback) => {
        // The first answer to a message is the one that counts, so the others are not for this listener to answer.
        if (action !== 'popupReady') { return; }
        resolve();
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
 * @param {unknown} message
 * @returns {message is import('ebireader-host-api').EmbeddedPopupDirectApiMessage}
 */
export function isEmbeddedPopupDirectApiMessage(message) {
    if (typeof message !== 'object' || message === null) { return false; }
    const data = /** @type {Record<string, unknown>} */ (message);
    return (
        typeof data.action === 'string' &&
        !Object.prototype.hasOwnProperty.call(data, 'token') &&
        !Object.prototype.hasOwnProperty.call(data, 'secret') &&
        !Object.prototype.hasOwnProperty.call(data, 'data')
    );
}

/**
 * @param {unknown} response
 * @returns {?import('ebireader-host-api').NativeAnkiConnectResponse}
 */
export function unwrapNativeAnkiConnectResponse(response) {
    const result = (
        response !== null &&
        typeof response === 'object' &&
        'result' in response
    ) ?
        /** @type {{result?: unknown}} */ (response).result :
        response;

    if (typeof result !== 'string') { return null; }

    const parsed = /** @type {unknown} */ (parseJson(result));
    if (typeof parsed !== 'object' || parsed === null) { return null; }

    const data = /** @type {Record<string, unknown>} */ (parsed);
    if (typeof data.ok !== 'boolean' || typeof data.status !== 'number' || !Object.prototype.hasOwnProperty.call(data, 'data')) {
        return null;
    }

    return /** @type {import('ebireader-host-api').NativeAnkiConnectResponse} */ (parsed);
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
 * Lets the app make Anki notes for words that were looked up earlier.
 * @param {typeof chrome.runtime} runtime
 * @param {(details: import('ebireader-host-api').LookupNoteDetails) => Promise<import('ebireader-host-api').LookupNoteResult>} addLookupNote
 * @returns {void}
 */
export function handleNativeAddLookupNote(runtime = chrome.runtime, addLookupNote) {
    /** @type {import('extension').ChromeRuntimeOnMessageCallback<import('ebireader-host-api').NativeAddLookupNoteMessage>} */
    const onMessage = ({action, params}) => {
        if (action !== 'nativeAddLookupNote') { return; }
        const {requestId, ...details} = params;
        void addLookupNote(details).then((result) => {
            void runtime.sendMessage({action: 'nativeLookupNoteResult', params: {requestId, ...result}});
        });
    };
    runtime.onMessage.addListener(onMessage);
}

/**
 * @param {typeof chrome.runtime} runtime
 * @param {import('ebireader-host-api').BridgeApiParams<'nativeOpenHostPage'>} params
 * @returns {Promise<boolean>}
 */
export async function sendNativeOpenHostPage(runtime = chrome.runtime, params) {
    const response = await sendBridgeMessage(runtime, 'nativeOpenHostPage', params);
    return Boolean(response && typeof response === 'object' && 'result' in response ? response.result : false);
}

/**
 * @param {typeof chrome.runtime} runtime
 * @param {import('ebireader-host-api').BridgeApiParams<'nativeSetSearchPageMode'>} params
 * @returns {Promise<void>}
 */
export async function sendNativeSetSearchPageMode(runtime = chrome.runtime, params) {
    await sendBridgeMessage(runtime, 'nativeSetSearchPageMode', params);
}

/**
 * @param {typeof chrome.runtime} runtime
 * @param {import('ebireader-host-api').BridgeApiParams<'nativeUpdateSearchPageQuery'>} params
 * @returns {Promise<void>}
 */
export async function sendNativeUpdateSearchPageQuery(runtime = chrome.runtime, params) {
    await sendBridgeMessage(runtime, 'nativeUpdateSearchPageQuery', params);
}

/**
 * @param {typeof chrome.runtime} runtime
 * @returns {Promise<boolean>}
 */
export async function getNativeSearchPageVisible(runtime = chrome.runtime) {
    const response = await sendBridgeMessage(runtime, 'nativeSearchPageVisible', void 0);
    return Boolean(response && typeof response === 'object' && 'result' in response ? response.result : false);
}

/**
 * @param {typeof chrome.runtime} runtime
 * @param {import('ebireader-host-api').BridgeApiParams<'nativeSearchPopupMessage'>} params
 * @returns {Promise<void>}
 */
export async function sendNativeSearchPopupMessage(runtime = chrome.runtime, params) {
    await sendBridgeMessage(runtime, 'nativeSearchPopupMessage', params);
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
