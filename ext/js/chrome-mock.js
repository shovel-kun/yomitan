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

import {parseJson} from './core/json.js';
import {log} from './core/log.js';

const CHROME_MOCK_BRAND_KEY = '__yomitanChromeMock';
const PORT_ID_KEY = '__portId';
const NATIVE_STORAGE_LOAD_KEY = '_nativeStorageLoad';
const NATIVE_STORAGE_SAVE_KEY = '_nativeStorageSave';

/**
 * @returns {boolean}
 */
function hasChromeMockBrand() {
    return globals.chrome?.[CHROME_MOCK_BRAND_KEY] === true;
}

/**
 * @param {string} key
 * @returns {unknown}
 */
function nativeStorageLoad(key) {
    const load = globals[NATIVE_STORAGE_LOAD_KEY];
    return typeof load === 'function' ? load(key) : void 0;
}

/**
 * @param {string} key
 * @param {unknown} value
 * @returns {void}
 */
function nativeStorageSave(key, value) {
    const save = globals[NATIVE_STORAGE_SAVE_KEY];
    if (typeof save === 'function') {
        save(key, value);
    }
}

/**
 * @returns {string}
 */
function getRuntimeOrigin() {
    const runtimeBaseUrl = globals.runtimeBaseUrl;
    if (typeof runtimeBaseUrl === 'string' && runtimeBaseUrl.length > 0) {
        try {
            return new URL(runtimeBaseUrl).origin;
        } catch (error) {
            log.error(error);
        }
    }

    if (typeof location === 'object' && location !== null && typeof location.origin === 'string' && location.origin.length > 0) {
        return location.origin;
    }

    return 'http://127.0.0.1:2453';
}

/** @type {import('ebireader-runtime').EmbeddedGlobals} */
const globals = /** @type {import('ebireader-runtime').EmbeddedGlobals} */ (/** @type {unknown} */ (globalThis));
/** @type {import('ebireader-runtime').ChromeMockApi} */
let chrome = (
    globals.chrome &&
    hasChromeMockBrand()
) ?
    globals.chrome :
    /** @type {import('ebireader-runtime').ChromeMockApi} */ (/** @type {unknown} */ ({}));
/** @type {import('ebireader-runtime').CrossFrameAPIConstructor | undefined} */
let CrossFrameAPI = globals.CrossFrameAPI;

/**
 * @typedef {{
 *     action: string;
 *     params: {
 *         callbackId?: number;
 *         messageId?: number;
 *         [key: string]: unknown;
 *     };
 * }} RuntimeMessage
 */

/**
 * @typedef {{
 *     __yomitanChromeMock: true;
 *     tabs: {
 *         create: import('ebireader-runtime').ChromeMockApi['tabs']['create'];
 *         connect: import('ebireader-runtime').ChromeMockApi['tabs']['connect'];
 *     };
 *     declarativeNetRequest: import('ebireader-runtime').ChromeMockApi['declarativeNetRequest'];
 *     scripting: import('ebireader-runtime').ChromeMockApi['scripting'];
 *     runtime: import('ebireader-runtime').ChromeMockApi['runtime'];
 *     lastError: import('ebireader-runtime').ChromeMockApi['lastError'];
 *     PlatformOs: import('ebireader-runtime').ChromeMockApi['PlatformOs'];
 *     permissions: import('ebireader-runtime').ChromeMockApi['permissions'];
 *     i18n: import('ebireader-runtime').ChromeMockApi['i18n'];
 *     storage: import('ebireader-runtime').ChromeMockApi['storage'];
 * }} ChromeMockBaseApi
 */

if (!hasChromeMockBrand()) {
    class ChromeEvent {
        /**
         * @param {import('ebireader-runtime').ChromeMockListener | null} [listenerAddedCallback]
         */
        constructor(listenerAddedCallback = null) {
            /** @type {Set<import('ebireader-runtime').ChromeMockListener>} */
            this._listeners = new Set();
            /** @type {import('ebireader-runtime').ChromeMockListener | null} */
            this._listenerAddedCallback = listenerAddedCallback;
        }

        /**
         * @param {import('ebireader-runtime').ChromeMockListener} listener
         */
        addListener(listener) {
            this._listeners.add(listener);
            if (this._listenerAddedCallback !== null) {
                this._listenerAddedCallback();
                this._listenerAddedCallback = null;
            }
        }

        /**
         * @param {import('ebireader-runtime').ChromeMockListener} listener
         */
        removeListener(listener) {
            this._listeners.delete(listener);
        }

        /**
         * @param {import('ebireader-runtime').ChromeMockListener} listener
         * @returns {boolean}
         */
        hasListener(listener) {
            return this._listeners.has(listener);
        }

        /**
         * @returns {boolean}
         */
        hasListeners() {
            return this._listeners.size > 0;
        }

        /**
         * @param {...unknown} args
         */
        callListeners(...args) {
            try {
                for (const listener of this._listeners) {
                    listener(...args);
                }
            } catch (error) {
                // eslint-disable-next-line no-console
                console.error(error);
            }
        }
    }

    class Port {
        /** @type {number | undefined} */
        __portId;

        /**
         * @param {string} name
         * @param {unknown} sender
         */
        constructor(name, sender) {
            /** @type {string} */
            this.name = name;
            /** @type {unknown} */
            this.sender = sender;
            /** @type {import('ebireader-runtime').ChromeMockEvent} */
            this.onDisconnect = new ChromeEvent();
            /** @type {import('ebireader-runtime').ChromeMockEvent} */
            this.onMessage = new ChromeEvent();
            /** @type {number | undefined} */
            this[PORT_ID_KEY] = void 0;
        }

        /**
         *
         */
        disconnect() {
            if (typeof this[PORT_ID_KEY] === 'number') {
                chrome.runtime.sendMessage({action: '__portDisconnect', params: {portId: this[PORT_ID_KEY]}});
            }
            this.onDisconnect.callListeners(this);
        }

        /**
         * @param {unknown} message
         */
        postMessage(message) {
            if (typeof this[PORT_ID_KEY] === 'number') {
                chrome.runtime.sendMessage({action: '__portPostMessage', params: {portId: this[PORT_ID_KEY], message}});
                return;
            }
            this.onMessage.callListeners(message);
        }
    }

    /** @type {Record<number, ((response?: unknown) => void) | undefined>} */
    const callbackRegistry = {};
    /** @type {Map<number, import('ebireader-runtime').ChromeMockPort>} */
    const portRegistry = new Map();
    /** @type {Map<string, unknown>} */
    const sessionStorageMap = new Map();
    let messageId = 0;
    let callbackId = 0;

    /** @param {() => void} fn */
    function defer(fn) {
        if (typeof setTimeout === 'function') {
            setTimeout(fn, 0);
        } else {
            fn();
        }
    }

    /**
     *
     */
    function ensureFrameIdentity() {
        if (!(typeof globals.tabId === 'number' && Number.isFinite(globals.tabId))) {
            globals.tabId = 1;
        }
        if (!(typeof globals.frameId === 'number' && Number.isFinite(globals.frameId))) {
            let isTop = false;
            try {
                isTop = typeof window !== 'undefined' && window.top === window;
            } catch {
                isTop = false;
            }
            if (isTop) {
                globals.frameId = 0;
            } else {
                const value = (Math.random() * 2147483647) | 0;
                globals.frameId = value === 0 ? 1 : value;
            }
        }
    }

    /**
     * @param {number} id
     * @returns {import('ebireader-runtime').RuntimeMessageSender}
     */
    function createSender(id) {
        if (id === 1) {
            return /** @type {import('ebireader-runtime').RuntimeMessageSender} */ ({id});
        }
        ensureFrameIdentity();
        return /** @type {import('ebireader-runtime').RuntimeMessageSender} */ ({
            id,
            tab: {id: globals.tabId ?? 1},
            frameId: globals.frameId ?? 0,
        });
    }

    /**
     * @param {unknown} message
     * @returns {RuntimeMessage}
     */
    function normalizeMessage(message) {
        if (typeof message === 'string') {
            try {
                return /** @type {RuntimeMessage} */ (parseJson(message));
            } catch (error) {
                log.error(error);
                return {action: message, params: {}};
            }
        }
        if (typeof message === 'object' && message !== null) {
            const objectMessage = /** @type {{action?: unknown, params?: unknown}} */ (message);
            /** @type {RuntimeMessage['params']} */
            let params = {};
            if (
                typeof objectMessage.params === 'object' &&
                objectMessage.params !== null &&
                !Array.isArray(objectMessage.params)
            ) {
                params = /** @type {RuntimeMessage['params']} */ (objectMessage.params);
            }
            return {
                action: typeof objectMessage.action === 'string' ? objectMessage.action : '',
                params,
            };
        }
        return {
            action: String(message),
            params: /** @type {RuntimeMessage['params']} */ ({}),
        };
    }

    /**
     * @param {((response?: unknown) => void) | undefined} callback
     * @returns {number}
     */
    function registerCallback(callback) {
        const id = messageId++;
        callbackRegistry[id] = callback;
        return id;
    }

    /**
     * @param {number} id
     * @param {unknown} response
     */
    function flushCallback(id, response) {
        const callback = callbackRegistry[id];
        if (typeof callback === 'function') {
            callback(response);
        }
        delete callbackRegistry[id];
    }

    /**
     * @param {{[key: string]: unknown} | undefined | null} defaults
     * @param {{[key: string]: unknown}} output
     */
    function fillStorageDefaults(defaults, output) {
        if (!defaults) {
            return;
        }
        for (const key of Object.keys(defaults)) {
            const value = nativeStorageLoad(key);
            output[key] = value ?? defaults[key];
        }
    }

    /** @type {ChromeMockBaseApi} */
    const chromeMock = {
        __yomitanChromeMock: true,
        tabs: {
            create(createProperties, callback) {
                const tab = /** @type {chrome.tabs.Tab} */ ({
                    id: 1,
                    windowId: globals.windowId ?? 1,
                    active: true,
                    url: typeof createProperties?.url === 'string' ? createProperties.url : '',
                });
                if (typeof callback === 'function') {
                    defer(() => callback(tab));
                    return;
                }
                return Promise.resolve(tab);
            },
            connect(tabId, connectInfo) {
                const frameId = typeof connectInfo?.frameId === 'number' ? connectInfo.frameId : 0;
                const name = typeof connectInfo?.name === 'string' ? connectInfo.name : '';
                return new Port(name, {tab: {id: tabId}, frameId});
            },
        },
        declarativeNetRequest: {
            getSessionRules(callback) {
                if (typeof callback === 'function') {
                    defer(() => callback([]));
                    return;
                }
                return Promise.resolve([]);
            },
            updateSessionRules(_options, callback) {
                if (typeof callback === 'function') {
                    defer(callback);
                    return;
                }
                return Promise.resolve();
            },
            getDynamicRules(callback) {
                if (typeof callback === 'function') {
                    defer(() => callback([]));
                    return;
                }
                return Promise.resolve([]);
            },
            updateDynamicRules(_options, callback) {
                if (typeof callback === 'function') {
                    defer(callback);
                    return;
                }
                return Promise.resolve();
            },
        },
        scripting: {
            insertCSS(_details, callback) {
                if (typeof callback === 'function') {
                    defer(callback);
                    return;
                }
                return Promise.resolve();
            },
            registerContentScripts(_scripts, callback) {
                if (typeof callback === 'function') {
                    defer(callback);
                    return;
                }
                return Promise.resolve();
            },
            getRegisteredContentScripts(_filter, callback) {
                if (typeof callback === 'function') {
                    defer(() => callback([]));
                    return;
                }
                return Promise.resolve([]);
            },
            unregisterContentScripts(_filter, callback) {
                if (typeof callback === 'function') {
                    defer(callback);
                    return;
                }
                return Promise.resolve();
            },
        },
        runtime: {
            getPlatformInfo(callback) {
                const result = /** @type {chrome.runtime.PlatformInfo} */ ({
                    os: 'android',
                    arch: 'arm',
                    nacl_arch: 'arm',
                });
                if (typeof callback === 'function') {
                    defer(() => callback(result));
                    return;
                }
                return Promise.resolve(result);
            },
            onMessage: new ChromeEvent(),
            sendMessage(message, callback) {
                const modifiedMessage = normalizeMessage(message);
                modifiedMessage.params.callbackId ??= callbackId++;
                const id = registerCallback(callback);
                modifiedMessage.params.messageId = id;

                this.onMessage.callListeners(
                    modifiedMessage,
                    createSender(globals.senderContext ?? 1),
                    /** @param {unknown} response */
                    (response) => {
                        flushCallback(id, response);
                    },
                );
            },
            sendMessageWithSender(message, senderId, callback) {
                const modifiedMessage = normalizeMessage(message);
                modifiedMessage.params.callbackId ??= callbackId++;
                const id = registerCallback(callback);
                modifiedMessage.params.messageId = id;

                this.onMessage.callListeners(
                    modifiedMessage,
                    createSender(senderId),
                    /** @param {unknown} response */
                    (response) => {
                        flushCallback(id, response);
                    },
                );
            },
            onInstalled: new ChromeEvent(),
            onConnect: new ChromeEvent(),
            connect(name) {
                const port = new Port(typeof name === 'string' ? name : '', void 0);
                this.onConnect.callListeners(port);
                return port;
            },
            getURL(url) {
                const path = (typeof url === 'string' && url.length > 0) ?
                    (url.startsWith('/') ? url : `/${url}`) :
                    '/';
                return `${getRuntimeOrigin()}${path}`;
            },
            getManifest() {
                return /** @type {chrome.runtime.Manifest} */ ({
                    manifest_version: 3,
                    name: 'Yomitan',
                    version: '0.0.0.0',
                    description: 'Japanese dictionary with Anki integration',
                    author: {email: 'themoeway@googlegroups.com'},
                    icons: {
                        16: 'images/icon16.png',
                        19: 'images/icon19.png',
                        32: 'images/icon32.png',
                        38: 'images/icon38.png',
                        48: 'images/icon48.png',
                        64: 'images/icon64.png',
                        128: 'images/icon128.png',
                    },
                    action: {
                        default_icon: {
                            16: 'images/icon16.png',
                            19: 'images/icon19.png',
                            32: 'images/icon32.png',
                            38: 'images/icon38.png',
                            48: 'images/icon48.png',
                            64: 'images/icon64.png',
                            128: 'images/icon128.png',
                        },
                        default_title: 'Yomitan',
                        default_popup: 'action-popup.html',
                    },
                    background: {
                        service_worker: 'sw.js',
                        type: 'module',
                    },
                    content_scripts: [
                        {
                            run_at: 'document_idle',
                            matches: ['http://*/*', 'https://*/*', 'file://*/*'],
                            match_about_blank: true,
                            all_frames: true,
                            js: ['js/app/content-script-wrapper.js'],
                        },
                    ],
                    minimum_chrome_version: '102.0.0.0',
                    options_ui: {
                        page: 'settings.html',
                        open_in_tab: true,
                    },
                    sandbox: {
                        pages: ['template-renderer.html'],
                    },
                    permissions: [
                        'storage',
                        'clipboardWrite',
                        'unlimitedStorage',
                        'declarativeNetRequest',
                        'scripting',
                        'offscreen',
                    ],
                    optional_permissions: ['clipboardRead', 'nativeMessaging'],
                    host_permissions: ['<all_urls>'],
                    commands: {
                        toggleTextScanning: {
                            suggested_key: {default: 'Alt+Delete'},
                            description: 'Toggle text scanning on/off',
                        },
                        openSettingsPage: {description: 'Open the settings page'},
                        openSearchPage: {
                            suggested_key: {default: 'Alt+Insert'},
                            description: 'Open the search page',
                        },
                        openPopupWindow: {description: 'Open the popup window'},
                    },
                    web_accessible_resources: [
                        {
                            resources: ['popup.html', 'template-renderer.html', 'js/*'],
                            matches: ['<all_urls>'],
                        },
                    ],
                    content_security_policy: {
                        extension_pages: "default-src 'self'; img-src blob: 'self'; style-src 'self' 'unsafe-inline'; media-src *; connect-src *",
                        sandbox: "sandbox allow-scripts; default-src 'self'; script-src 'self' 'unsafe-eval'; style-src 'unsafe-inline'",
                    },
                });
            },
        },
        lastError: void 0,
        PlatformOs: {
            get platformOs() {
                return 'android';
            },
        },
        permissions: {
            onAdded: new ChromeEvent(),
            onRemoved: new ChromeEvent(),
            getAll(callback) {
                const permissions = /** @type {chrome.permissions.Permissions} */ ({
                    origins: ['https://www.google.com'],
                });
                if (typeof callback === 'function') {
                    defer(() => callback(permissions));
                    return;
                }
                return Promise.resolve(permissions);
            },
        },
        i18n: {
            getUILanguage() {
                return 'en';
            },
        },
        storage: {
            session: {
                get(keys, callback) {
                    /** @type {{[key: string]: unknown}} */
                    const result = {};
                    if (Array.isArray(keys)) {
                        for (const key of keys) {
                            result[key] = sessionStorageMap.get(key);
                        }
                    } else if (typeof keys === 'string') {
                        result[keys] = sessionStorageMap.get(keys);
                    } else if (keys && typeof keys === 'object') {
                        for (const key of Object.keys(keys)) {
                            result[key] = sessionStorageMap.has(key) ? sessionStorageMap.get(key) : keys[key];
                        }
                    }
                    if (typeof callback === 'function') {
                        defer(() => callback(result));
                        return;
                    }
                    return Promise.resolve(result);
                },
                set(items, callback) {
                    for (const [key, value] of Object.entries(items)) {
                        sessionStorageMap.set(key, value);
                    }
                    if (typeof callback === 'function') {
                        defer(callback);
                        return;
                    }
                    return Promise.resolve();
                },
                remove(keys, callback) {
                    if (Array.isArray(keys)) {
                        for (const key of keys) {
                            sessionStorageMap.delete(key);
                        }
                    } else if (typeof keys === 'string') {
                        sessionStorageMap.delete(keys);
                    }
                    if (typeof callback === 'function') {
                        defer(callback);
                        return;
                    }
                    return Promise.resolve();
                },
            },
            local: {
                get(keys, callback) {
                    /** @type {{[key: string]: unknown}} */
                    const result = {};
                    if (Array.isArray(keys)) {
                        for (const key of keys) {
                            result[key] = nativeStorageLoad(key);
                        }
                    } else if (typeof keys === 'string') {
                        result[keys] = nativeStorageLoad(keys);
                    } else if (keys && typeof keys === 'object') {
                        fillStorageDefaults(keys, result);
                    }
                    if (typeof callback === 'function') {
                        callback(result);
                        return;
                    }
                    return Promise.resolve(result);
                },
                set(items, callback) {
                    try {
                        for (const [key, value] of Object.entries(items)) {
                            nativeStorageSave(key, value);
                        }
                        if (typeof callback === 'function') {
                            callback();
                            return;
                        }
                        return Promise.resolve();
                    } catch (error) {
                        log.error(error);
                        if (typeof callback === 'function') {
                            callback(error);
                            return;
                        }
                        return Promise.reject(error);
                    }
                },
                remove(keys, callback) {
                    void keys;
                    if (typeof callback === 'function') {
                        callback();
                        return;
                    }
                    return Promise.resolve();
                },
            },
        },
    };

    chrome = /** @type {import('ebireader-runtime').ChromeMockApi} */ (/** @type {unknown} */ (chromeMock));
    globals.chrome = chrome;

    chrome.runtime.onMessage.addListener((message) => {
        if (!message || typeof message !== 'object') {
            return false;
        }

        const {action, params} = /** @type {{action?: unknown, params?: {[key: string]: unknown}}} */ (message);

        if (action === '__portConnect') {
            const portId = typeof params?.portId === 'number' ? params.portId : null;
            if (portId === null) {
                return true;
            }
            const name = typeof params?.name === 'string' ? params.name : '';
            const port = new Port(name, params?.sender);
            port[PORT_ID_KEY] = portId;
            portRegistry.set(portId, port);
            chrome.runtime.onConnect.callListeners(port);
            return true;
        }

        if (action === '__portDeliver') {
            const portId = typeof params?.portId === 'number' ? params.portId : null;
            if (portId === null) {
                return true;
            }
            portRegistry.get(portId)?.onMessage.callListeners(params?.message);
            return true;
        }

        if (action === '__portDisconnectDeliver') {
            const portId = typeof params?.portId === 'number' ? params.portId : null;
            if (portId === null) {
                return true;
            }
            const port = portRegistry.get(portId);
            if (port) {
                portRegistry.delete(portId);
                port.onDisconnect.callListeners(port);
            }
            return true;
        }

        return false;
    });

    CrossFrameAPI = class ChromeMockCrossFrameAPI {
        /**
         * @param {unknown} api
         * @param {number} tabId
         * @param {number} frameId
         */
        constructor(api, tabId, frameId) {
            /** @type {unknown} */
            this.api = api;
            /** @type {number} */
            this.tabId = tabId;
            /** @type {number} */
            this.frameId = frameId;
        }

        /**
         *
         */
        prepare() {}
    };

    globals.CrossFrameAPI = CrossFrameAPI;
}

const exportedChrome = /** @type {typeof globalThis.chrome} */ (/** @type {unknown} */ (chrome));

export {exportedChrome as chrome, CrossFrameAPI};
