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

import {ClipboardMonitor} from '../comm/clipboard-monitor.js';
import {ClipboardReader} from '../comm/clipboard-reader.js';
import {toError} from '../core/to-error.js';
import {DictionaryDatabase} from '../dictionary/dictionary-database.js';
import {Translator} from '../language/translator.js';
import {chrome} from '../chrome-mock.js';
import {ClipboardReaderProxy, DictionaryDatabaseProxy, OffscreenProxy, TranslatorProxy} from '../background/offscreen-proxy.js';

/** @type {import('ebireader-runtime').EmbeddedGlobals} */
const globals = /** @type {import('ebireader-runtime').EmbeddedGlobals} */ (/** @type {unknown} */ (globalThis));

/**
 * @param {() => void} fn
 * @returns {void}
 */
function defer(fn) {
    if (typeof setTimeout === 'function') {
        setTimeout(() => fn(), 0);
    } else {
        fn();
    }
}

/**
 * @returns {chrome.tabs.Tab}
 */
function createCurrentTab() {
    const url = (typeof location === 'object' && location !== null && typeof location.href === 'string') ?
        location.href :
        'about:blank';
    return /** @type {chrome.tabs.Tab} */ ({
        id: globals.tabId ?? 1,
        windowId: globals.windowId ?? 1,
        active: true,
        url,
    });
}

/**
 * @returns {chrome.windows.Window}
 */
function createCurrentWindow() {
    return /** @type {chrome.windows.Window} */ ({
        id: globals.windowId ?? 1,
        focused: true,
        tabs: [createCurrentTab()],
    });
}

/**
 * Before a screenshot Yomitan asks the page's frontend to hide its popups. There is no frontend here, and nothing
 * to hide because the picture comes from the manga page itself.
 * @param {unknown} message
 * @returns {boolean}
 */
function isFrontendOverride(message) {
    if (typeof message !== 'object' || message === null) { return false; }
    const {action} = /** @type {{action?: unknown}} */ (message);
    return action === 'frontendSetAllVisibleOverride' || action === 'frontendClearAllVisibleOverride';
}

/**
 * Takes the place of a browser screenshot: the part of the manga page that the lookup came from.
 * @param {{format?: string, quality?: number}} options
 * @returns {Promise<string>} A data URL.
 */
async function captureLookupPicture({format = 'jpeg', quality = 100}) {
    const {handleCaptureLookupPicture} = globals;
    const dataUrl = typeof handleCaptureLookupPicture === 'function' ? await handleCaptureLookupPicture(format, quality) : null;
    if (typeof dataUrl !== 'string') { throw new Error('There is no manga page to take a picture of'); }
    return dataUrl;
}

/**
 * Installs the background-only chrome APIs that inherited upstream backend code still expects.
 * The popup/content roles do not need this larger surface.
 * @returns {void}
 */
function installEmbeddedBackgroundChromeApis() {
    const tabs = /** @type {import('ebireader-runtime').ChromeMockApi['tabs']} */ (/** @type {unknown} */ (chrome.tabs));

    if (typeof tabs.query !== 'function') {
        tabs.query = /** @type {import('ebireader-runtime').ChromeMockApi['tabs']['query']} */ (function query(_queryInfo, callback) {
            const tabList = [createCurrentTab()];
            if (typeof callback === 'function') {
                defer(() => callback(tabList));
                return;
            }
            return Promise.resolve(tabList);
        });
    }

    if (typeof tabs.sendMessage !== 'function') {
        tabs.sendMessage = /** @type {import('ebireader-runtime').ChromeMockApi['tabs']['sendMessage']} */ (function sendMessage(_tabId, message, options, callback) {
            /** @type {((response?: unknown) => void) | undefined} */
            let actualCallback = callback;
            if (typeof options === 'function') {
                actualCallback = /** @type {(response?: unknown) => void} */ (options);
            }
            if (typeof actualCallback === 'function') {
                const respond = actualCallback;
                if (isFrontendOverride(message)) {
                    defer(() => respond({result: null}));
                    return;
                }
                chrome.runtime.sendMessage(message, respond);
                return;
            }
            return Promise.resolve(void 0);
        });
    }

    if (typeof tabs.get !== 'function') {
        tabs.get = /** @type {import('ebireader-runtime').ChromeMockApi['tabs']['get']} */ (function get(tabId, callback) {
            const tab = /** @type {chrome.tabs.Tab} */ ({
                ...createCurrentTab(),
                id: tabId,
            });
            if (typeof callback === 'function') {
                defer(() => callback(tab));
                return;
            }
            return Promise.resolve(tab);
        });
    }

    if (typeof tabs.update !== 'function') {
        tabs.update = /** @type {import('ebireader-runtime').ChromeMockApi['tabs']['update']} */ (function update(tabId, updateProperties, callback) {
            const tab = /** @type {chrome.tabs.Tab} */ ({
                ...createCurrentTab(),
                id: tabId,
                active: typeof updateProperties?.active === 'boolean' ? updateProperties.active : true,
            });
            if (typeof callback === 'function') {
                defer(() => callback(tab));
                return;
            }
            return Promise.resolve(tab);
        });
    }

    if (typeof tabs.captureVisibleTab !== 'function') {
        tabs.captureVisibleTab = /** @type {import('ebireader-runtime').ChromeMockApi['tabs']['captureVisibleTab']} */ (function captureVisibleTab(_windowId, options, callback) {
            const runtime = /** @type {{lastError?: Error}} */ (chrome.runtime);
            void captureLookupPicture(options).then(callback, (error) => {
                // Callers read the reason from here, as with every chrome API that takes a callback.
                runtime.lastError = toError(error);
                callback('');
                delete runtime.lastError;
            });
        });
    }

    if (typeof tabs.getZoom !== 'function') {
        tabs.getZoom = /** @type {import('ebireader-runtime').ChromeMockApi['tabs']['getZoom']} */ (function getZoom(_tabId, callback) {
            if (typeof callback === 'function') {
                defer(() => callback(1));
                return;
            }
            return Promise.resolve(1);
        });
    }

    if (!(typeof chrome.windows === 'object' && chrome.windows !== null)) {
        chrome.windows = /** @type {typeof chrome.windows} */ ({});
    }
    const windows = /** @type {import('ebireader-runtime').ChromeMockApi['windows']} */ (/** @type {unknown} */ (chrome.windows));

    if (typeof windows.create !== 'function') {
        windows.create = /** @type {import('ebireader-runtime').ChromeMockApi['windows']['create']} */ (function create(createData, callback) {
            const currentTab = createCurrentTab();
            const window = /** @type {chrome.windows.Window} */ ({
                ...createCurrentWindow(),
                tabs: [
                    {
                        ...currentTab,
                        url: typeof createData?.url === 'string' ? createData.url : currentTab.url,
                    },
                ],
            });
            if (typeof callback === 'function') {
                defer(() => callback(window));
                return;
            }
            return Promise.resolve(window);
        });
    }

    if (typeof windows.get !== 'function') {
        windows.get = /** @type {import('ebireader-runtime').ChromeMockApi['windows']['get']} */ (function get(windowId, getInfo, callback) {
            /** @type {((window: chrome.windows.Window) => void) | undefined} */
            const actualCallback = typeof getInfo === 'function' ?
                /** @type {(window: chrome.windows.Window) => void} */ (getInfo) :
                callback;
            const window = /** @type {chrome.windows.Window} */ ({
                ...createCurrentWindow(),
                id: windowId,
            });
            if (typeof actualCallback === 'function') {
                defer(() => actualCallback(window));
                return;
            }
            return Promise.resolve(window);
        });
    }

    if (typeof windows.update !== 'function') {
        windows.update = /** @type {import('ebireader-runtime').ChromeMockApi['windows']['update']} */ (function update(windowId, updateInfo, callback) {
            const window = /** @type {chrome.windows.Window} */ ({
                ...createCurrentWindow(),
                id: windowId,
                focused: typeof updateInfo?.focused === 'boolean' ? updateInfo.focused : true,
            });
            if (typeof callback === 'function') {
                defer(() => callback(window));
                return;
            }
            return Promise.resolve(window);
        });
    }
}

/**
 * @param {import('../extension/web-extension.js').WebExtension} webExtension
 * @returns {{
 *   offscreen: import('../background/offscreen-proxy.js').OffscreenProxy | null,
 *   dictionaryDatabase: import('../dictionary/dictionary-database.js').DictionaryDatabase | import('../background/offscreen-proxy.js').DictionaryDatabaseProxy,
 *   translator: import('../language/translator.js').Translator | import('../background/offscreen-proxy.js').TranslatorProxy,
 *   clipboardReader: import('../comm/clipboard-reader.js').ClipboardReader | import('../background/offscreen-proxy.js').ClipboardReaderProxy,
 *   clipboardMonitor: import('../comm/clipboard-monitor.js').ClipboardMonitor,
 * }}
 */
export function createEmbeddedBackgroundServices(webExtension) {
    installEmbeddedBackgroundChromeApis();

    if (!chrome.offscreen) {
        const dictionaryDatabase = new DictionaryDatabase();
        const translator = new Translator(dictionaryDatabase);
        const clipboardReader = new ClipboardReader(
            (typeof document === 'object' && document !== null ? document : null),
            '#clipboard-paste-target',
            '#clipboard-rich-content-paste-target',
        );
        return {
            offscreen: null,
            dictionaryDatabase,
            translator,
            clipboardReader,
            clipboardMonitor: new ClipboardMonitor(clipboardReader),
        };
    }

    const offscreen = new OffscreenProxy(webExtension);
    const dictionaryDatabase = new DictionaryDatabaseProxy(offscreen);
    const translator = new TranslatorProxy(offscreen);
    const clipboardReader = new ClipboardReaderProxy(offscreen);
    return {
        offscreen,
        dictionaryDatabase,
        translator,
        clipboardReader,
        clipboardMonitor: new ClipboardMonitor(clipboardReader),
    };
}

/**
 * The embedded runtime uses the native bridge instead of the upstream service/shared-worker
 * message-channel setup, so there is nothing to attach here.
 * @param {(event: MessageEvent<import('api').PmApiMessageAny>) => boolean} _onPmMessage
 * @param {(event: MessageEvent<import('api').PmApiMessageAny>) => void} _onPmMessageError
 */
export function prepareEmbeddedBackgroundMessageBridge(_onPmMessage, _onPmMessageError) {}
