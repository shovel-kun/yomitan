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

import {installEmbeddedBackgroundBridge, installEmbeddedClientBridge} from './native-bridge.js';
import {hasBackgroundMainStarted, markBackgroundMainStarted} from './runtime-role.js';

export {RuntimeRole} from './runtime-role.js';

/**
 * @param {import('ebireader-runtime').RuntimeRole} role
 * @param {typeof chrome.runtime} runtime
 * @returns {{dispose: () => void}}
 */
export function installEmbeddedClientRuntime(role, runtime = chrome.runtime) {
    return installEmbeddedClientBridge(role, runtime);
}

/**
 * @param {typeof chrome.runtime} runtime
 * @returns {boolean}
 */
export function installEmbeddedBackgroundRuntime(runtime = chrome.runtime) {
    if (hasBackgroundMainStarted()) {
        return false;
    }
    markBackgroundMainStarted();
    installEmbeddedBackgroundBridge(runtime);
    return true;
}
