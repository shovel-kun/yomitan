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

import {parseJson} from '../core/json.js';
import {getCurrentRuntimeSenderId, installRuntimeRole, isMessageFromCurrentRuntime, RuntimeRole} from './runtime-role.js';

/**
 * @returns {boolean}
 */
function hasKmpJsBridge() {
    return typeof window.kmpJsBridge?.callNative === 'function';
}

/**
 * @param {unknown} rawMessage
 * @returns {unknown|null}
 */
function decodeNativeMessage(rawMessage) {
    try {
        return parseJson(decodeURI(String(rawMessage)));
    } catch (error) {
        // eslint-disable-next-line no-console
        console.error('Failed to parse message from native environment:', error);
        return null;
    }
}

/**
 * @param {unknown} message
 * @returns {number|null}
 */
function extractCallbackId(message) {
    if (typeof message !== 'object' || message === null) { return null; }
    const params = /** @type {{params?: {callbackId?: unknown}}} */ (message).params;
    return typeof params?.callbackId === 'number' ? params.callbackId : null;
}

/**
 * @returns {{postMessageToNative: (message: unknown, sender: chrome.runtime.MessageSender) => void}}
 */
function createQueuedNativePoster() {
    /** @type {string[]} */
    const nativeMessageQueue = [];
    let nativeQueueFlushScheduled = false;

    const flushNativeMessageQueue = () => {
        nativeQueueFlushScheduled = false;

        if (!hasKmpJsBridge()) {
            if (nativeMessageQueue.length > 0) {
                nativeQueueFlushScheduled = true;
                setTimeout(flushNativeMessageQueue, 50);
            }
            return;
        }

        while (nativeMessageQueue.length > 0) {
            const payload = nativeMessageQueue.shift();
            if (typeof payload === 'string') {
                window.kmpJsBridge?.callNative('postMessage', payload, null);
            }
        }
    };

    return {
        /**
         * @param {unknown} message
         * @param {chrome.runtime.MessageSender} sender
         * @returns {void}
         */
        postMessageToNative(message, sender) {
            const payload = JSON.stringify({message, sender});

            if (hasKmpJsBridge()) {
                window.kmpJsBridge?.callNative('postMessage', payload, null);
                return;
            }

            nativeMessageQueue.push(payload);
            if (!nativeQueueFlushScheduled) {
                nativeQueueFlushScheduled = true;
                setTimeout(flushNativeMessageQueue, 50);
            }
        },
    };
}

/**
 * @param {import('ebireader-runtime').RuntimeRole} role
 * @param {typeof chrome.runtime} runtime
 * @returns {{dispose: () => void}}
 */
export function installEmbeddedClientBridge(role, runtime = chrome.runtime) {
    installRuntimeRole(role);
    const {postMessageToNative} = createQueuedNativePoster();
    /** @type {Map<number, import('extension').ChromeRuntimeMessageSendResponseFunction>} */
    const callbackMap = new Map();

    /** @param {unknown} rawMessage */
    const onNativeMessage = (rawMessage) => {
        const message = decodeNativeMessage(rawMessage);
        if (message === null || typeof message !== 'object') { return; }

        const messageId = /** @type {{messageId?: unknown}} */ (message).messageId;
        if (typeof messageId === 'number' && /** @type {{response?: unknown}} */ (message).response) {
            const callback = callbackMap.get(messageId);
            if (typeof callback === 'function') {
                callback(/** @type {{response: unknown}} */ (message).response);
                callbackMap.delete(messageId);
            }
            return;
        }

        if (/** @type {{sender?: unknown}} */ (message).sender) {
            const sender = /** @type {{sender: {id: number}, message: unknown}} */ (message).sender;
            void runtime.sendMessageWithSender(/** @type {{message: unknown}} */ (message).message, sender.id);
        } else {
            void runtime.sendMessage(/** @type {{message: unknown}} */ (message).message ?? message);
        }
    };

    window.onNativeMessage = onNativeMessage;

    /** @type {import('extension').ChromeRuntimeOnMessageCallback} */
    const onRuntimeMessage = (message, sender, callback) => {
        if (!isMessageFromCurrentRuntime(sender)) { return true; }

        postMessageToNative(message, /** @type {chrome.runtime.MessageSender} */ (sender));

        const callbackId = extractCallbackId(message);
        if (callbackId !== null) {
            callbackMap.set(callbackId, callback);
        }
        return true;
    };

    runtime.onMessage.addListener(onRuntimeMessage);

    return {
        dispose() {
            runtime.onMessage.removeListener(onRuntimeMessage);
            if (window.onNativeMessage === onNativeMessage) {
                delete window.onNativeMessage;
            }
        },
    };
}

/**
 * @param {typeof chrome.runtime} runtime
 * @returns {{dispose: () => void}}
 * @throws {Error}
 */
export function installEmbeddedBackgroundBridge(runtime = chrome.runtime) {
    installRuntimeRole(RuntimeRole.background);
    const senderId = getCurrentRuntimeSenderId();
    if (typeof senderId !== 'number') {
        throw new Error('Background sender id is not configured');
    }

    /** @type {import('extension').ChromeRuntimeOnMessageCallback} */
    const onRuntimeMessage = (message, sender, callback) => {
        if (typeof sender?.id !== 'number' || sender.id !== senderId) { return; }

        globalThis.returns(JSON.stringify({message, sender: {id: senderId}}));

        if (typeof callback === 'function') {
            callback({});
        }
    };

    runtime.onMessage.addListener(onRuntimeMessage);

    return {
        dispose() {
            runtime.onMessage.removeListener(onRuntimeMessage);
        },
    };
}
