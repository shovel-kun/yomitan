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

export type RuntimeRole = 'background' | 'popup' | 'content' | 'settings' | 'search';

export type KmpJsBridge = {
    callNative(methodName: 'postMessage', payload: string, callback: ((result: string) => void) | null): void;
};

export type ChromeMockListener = (...args: unknown[]) => void;

export type ChromeMockEvent<TListener extends ChromeMockListener = ChromeMockListener> = {
    addListener(listener: TListener): void;
    removeListener(listener: TListener): void;
    hasListener(listener: TListener): boolean;
    hasListeners(): boolean;
    callListeners(...args: Parameters<TListener>): void;
};

export type ChromeMockPort = {
    name: string;
    sender?: unknown;
    onDisconnect: ChromeMockEvent<(port: ChromeMockPort) => void>;
    onMessage: ChromeMockEvent<(message: unknown) => void>;
    __portId?: number;
    disconnect(): void;
    postMessage(message: unknown): void;
};

export type RuntimeMessageSender = {
    id?: number;
    tab?: {id: number};
    frameId?: number;
};

export type ChromeMockStorageArea = {
    get(
        keys?: string | string[] | {[key: string]: unknown} | null,
        callback?: (items: {[key: string]: unknown}) => void,
    ): Promise<{[key: string]: unknown}> | void;
    set(items: {[key: string]: unknown}, callback?: (error?: unknown) => void): Promise<void> | void;
    remove(keys: string | string[], callback?: () => void): Promise<void> | void;
};

export type ChromeMockApi = {
    __yomitanChromeMock: true;
    tabs: {
        create(createProperties: {url?: string}, callback?: (tab: chrome.tabs.Tab) => void): Promise<chrome.tabs.Tab> | void;
        connect(tabId: number, connectInfo?: {frameId?: number, name?: string}): ChromeMockPort;
        query(
            queryInfo: chrome.tabs.QueryInfo,
            callback?: (tabs: chrome.tabs.Tab[]) => void,
        ): Promise<chrome.tabs.Tab[]> | void;
        sendMessage(
            tabId: number,
            message: unknown,
            options?: chrome.tabs.MessageSendOptions | ((response?: unknown) => void),
            callback?: (response?: unknown) => void,
        ): void;
        get(tabId: number, callback?: (tab: chrome.tabs.Tab) => void): Promise<chrome.tabs.Tab> | void;
        update(
            tabId: number,
            updateProperties: chrome.tabs.UpdateProperties,
            callback?: (tab: chrome.tabs.Tab) => void,
        ): Promise<chrome.tabs.Tab> | void;
        captureVisibleTab(
            windowId: number,
            options: {format?: string, quality?: number},
            callback: (dataUrl: string) => void,
        ): void;
        getZoom(tabId: number, callback?: (zoomFactor: number) => void): Promise<number> | void;
    };
    windows: {
        create(
            createData: chrome.windows.CreateData,
            callback?: (window: chrome.windows.Window) => void,
        ): Promise<chrome.windows.Window> | void;
        get(
            windowId: number,
            getInfo?: {[key: string]: unknown} | ((window: chrome.windows.Window) => void),
            callback?: (window: chrome.windows.Window) => void,
        ): Promise<chrome.windows.Window> | void;
        update(
            windowId: number,
            updateInfo: chrome.windows.UpdateInfo,
            callback?: (window: chrome.windows.Window) => void,
        ): Promise<chrome.windows.Window> | void;
    };
    declarativeNetRequest: {
        getSessionRules(callback?: (rules: chrome.declarativeNetRequest.Rule[]) => void): Promise<chrome.declarativeNetRequest.Rule[]> | void;
        updateSessionRules(options: chrome.declarativeNetRequest.UpdateRuleOptions, callback?: () => void): Promise<void> | void;
        getDynamicRules(callback?: (rules: chrome.declarativeNetRequest.Rule[]) => void): Promise<chrome.declarativeNetRequest.Rule[]> | void;
        updateDynamicRules(options: chrome.declarativeNetRequest.UpdateRuleOptions, callback?: () => void): Promise<void> | void;
    };
    scripting: {
        insertCSS(details: unknown, callback?: () => void): Promise<void> | void;
        registerContentScripts(scripts: unknown, callback?: () => void): Promise<void> | void;
        getRegisteredContentScripts(filter?: unknown, callback?: (scripts: unknown[]) => void): Promise<unknown[]> | void;
        unregisterContentScripts(filter?: unknown, callback?: () => void): Promise<void> | void;
    };
    runtime: {
        getPlatformInfo(callback?: (platformInfo: chrome.runtime.PlatformInfo) => void): Promise<chrome.runtime.PlatformInfo> | void;
        onMessage: ChromeMockEvent<(message: unknown, sender: RuntimeMessageSender, sendResponse: (response?: unknown) => void) => void>;
        sendMessage(message: unknown, callback?: (response?: unknown) => void): void;
        sendMessageWithSender(message: unknown, senderId: number, callback?: (response?: unknown) => void): void;
        onInstalled: ChromeMockEvent<(details: unknown) => void>;
        onConnect: ChromeMockEvent<(port: ChromeMockPort) => void>;
        connect(name?: string): ChromeMockPort;
        getURL(url: string): string;
        getManifest(): chrome.runtime.Manifest;
    };
    lastError: {message: string} | undefined;
    PlatformOs: {
        readonly platformOs: string;
    };
    permissions: {
        onAdded: ChromeMockEvent<(permissions: chrome.permissions.Permissions) => void>;
        onRemoved: ChromeMockEvent<(permissions: chrome.permissions.Permissions) => void>;
        getAll(callback?: (permissions: chrome.permissions.Permissions) => void): Promise<chrome.permissions.Permissions> | void;
    };
    i18n: {
        getUILanguage(): string;
    };
    storage: {
        session: ChromeMockStorageArea;
        local: ChromeMockStorageArea;
    };
};

export type CrossFrameAPIInstance = {
    api: unknown;
    tabId: number;
    frameId: number;
    prepare(): void;
};

export type CrossFrameAPIConstructor = new (api: unknown, tabId: number, frameId: number) => CrossFrameAPIInstance;

export type EmbeddedGlobals = {
    chrome?: ChromeMockApi;
    CrossFrameAPI?: CrossFrameAPIConstructor;
    senderContext?: number;
    runtimeBaseUrl?: string;
    tabId?: number;
    windowId?: number;
    frameId?: number;
    top?: Window | null;
    window?: Window;
    _nativeStorageSave?: (key: string, value: unknown) => void;
    _nativeStorageLoad?: (key: string) => unknown;
    _nativeDictionaryImport?: (archiveContent: string, detailsJson: string) => string;
    handleAnkiConnectAction?: (bodyJson: string, server: string | null) => Promise<string>;
    handleCaptureLookupPicture?: (format: string, quality: number) => Promise<string | null>;
    _db?: unknown;
    __yomitanBackgroundMainStarted?: boolean;
};

declare global {
    interface Window {
        kmpJsBridge?: KmpJsBridge;
        onNativeMessage?: (message: string) => void;
    }

    interface Chrome {
        __yomitanChromeMock?: true;
    }

    namespace chrome.runtime {
        function sendMessageWithSender(
            message: unknown,
            senderId: number,
            callback?: (response?: unknown) => void,
        ): void;

        interface MessageSender {
            id?: number;
        }

        interface Port {
            __portId?: number;
        }
    }

    let senderContext: number | undefined;
    // eslint-disable-next-line no-underscore-dangle
    let __yomitanBackgroundMainStarted: boolean | undefined;
    function returns(payload: string): void;
}

export {};
