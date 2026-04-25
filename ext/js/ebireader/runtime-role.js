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

export const RuntimeRole = Object.freeze({
    background: 'background',
    popup: 'popup',
    content: 'content',
    settings: 'settings',
    search: 'search',
});

const runtimeSenderIds = Object.freeze({
    [RuntimeRole.background]: 1,
    [RuntimeRole.popup]: 2,
    [RuntimeRole.content]: 3,
    [RuntimeRole.settings]: 4,
    [RuntimeRole.search]: 5,
});

/** @type {typeof globalThis & import('ebireader-runtime').EmbeddedGlobals} */
const globals = /** @type {typeof globalThis & import('ebireader-runtime').EmbeddedGlobals} */ (globalThis);

/**
 * @param {import('ebireader-runtime').RuntimeRole} role
 * @returns {number}
 * @throws {Error}
 */
export function getRuntimeSenderId(role) {
    const senderId = runtimeSenderIds[role];
    if (typeof senderId !== 'number') {
        throw new Error(`Unsupported runtime role: ${String(role)}`);
    }
    return senderId;
}

/**
 * @param {import('ebireader-runtime').RuntimeRole} role
 * @returns {number}
 */
export function installRuntimeRole(role) {
    const senderId = getRuntimeSenderId(role);
    globals.senderContext = senderId;
    return senderId;
}

/**
 * @returns {number|undefined}
 */
export function getCurrentRuntimeSenderId() {
    return typeof globals.senderContext === 'number' ? globals.senderContext : void 0;
}

/**
 * @param {chrome.runtime.MessageSender|undefined|null} sender
 * @returns {boolean}
 */
export function isMessageFromCurrentRuntime(sender) {
    const senderId = getCurrentRuntimeSenderId();
    return typeof senderId === 'number' && typeof sender?.id === 'number' && sender.id === senderId;
}

/**
 * @returns {boolean}
 */
export function hasBackgroundMainStarted() {
    // eslint-disable-next-line no-underscore-dangle
    return globals.__yomitanBackgroundMainStarted === true;
}

/** */
export function markBackgroundMainStarted() {
    // eslint-disable-next-line no-underscore-dangle
    globals.__yomitanBackgroundMainStarted = true;
}
