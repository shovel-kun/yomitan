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

import type * as DictionaryDatabase from './dictionary-database';
import type * as DictionaryImporter from './dictionary-importer';
import type * as DictionaryWorker from './dictionary-worker';
import type * as Display from './display';
import type * as Popup from './popup';
import type * as Core from './core';
import type {
    ApiMap as BaseApiMap,
    ApiMapInit as BaseApiMapInit,
    ApiHandler as BaseApiHandler,
    ApiNames as BaseApiNames,
    ApiParams as BaseApiParams,
    ApiReturn as BaseApiReturn,
} from './api-map';

export type ResolvedLookup = {
    /** The text as it was looked up, before deinflection. */
    sourceText: string;
    /** The headword that matched. */
    term: string;
    /** Empty for a kanji entry. */
    reading: string;
};

/** The match is null when no entry was found. */
export type NativeResolvedLookupParams = {
    requestId: number;
} & {[Key in keyof ResolvedLookup]: ResolvedLookup[Key] | null};

/** A word that was looked up earlier, with the sentence it was in. */
export type LookupNoteDetails = {
    term: string;
    reading: string;
    /** The text as it was looked up, before deinflection. */
    sourceText: string;
    sentence: string;
    /** Where `sourceText` starts in `sentence`. */
    sentenceOffset: number;
    /** Names the manga and the chapter that the word was read in. Empty when they are gone. */
    documentTitle: string;
    /** The chapter's web address. Empty when it has none. */
    url: string;
};

/**
 * - `ankiDisabled`: Anki is turned off in the settings.
 * - `ankiUnavailable`: Anki doesn't answer.
 * - `noCardFormat`: no card format has a deck and a model.
 * - `noEntry`: the dictionaries don't have the word.
 */
export type LookupNoteStatus = 'added' | 'duplicate' | 'failed' | 'noEntry' | 'noCardFormat' | 'ankiDisabled' | 'ankiUnavailable';

export type LookupNoteResult = {
    status: LookupNoteStatus;
    /** What went wrong, in the words of whatever failed. */
    message: string | null;
};

export type NativeAddLookupNoteMessage = {
    action: 'nativeAddLookupNote';
    params: {requestId: number} & LookupNoteDetails;
};

export type DisplayPopupPositionParams = {
    viewport: Popup.Rect;
    popupPosition: Popup.SizeRect;
    sourceRects: Popup.Rect[];
};

export type HostPageName = 'settings' | 'search';

export type SearchPageMode = 'full' | 'popup';

export type BridgeApiSurface = {
    popupConnected: {
        params: void;
        return: void;
    };
    popupReady: {
        params: void;
        return: void;
    };
    displayPopupPosition: {
        params: DisplayPopupPositionParams;
        return: void;
    };
    nativeResolvedLookup: {
        params: NativeResolvedLookupParams;
        return: void;
    };
    nativeLookupNoteResult: {
        params: {requestId: number} & LookupNoteResult;
        return: void;
    };
    nativeOpenHostPage: {
        params: {
            page: HostPageName;
        };
        return: boolean;
    };
    nativeSetSearchPageMode: {
        params: {
            mode: SearchPageMode;
        };
        return: void;
    };
    nativeUpdateSearchPageQuery: {
        params: {
            text: string;
            animate: boolean;
        };
        return: void;
    };
    nativeSearchPageVisible: {
        params: void;
        return: boolean;
    };
    nativeSearchPopupMessage: {
        params: {
            message: Display.DirectApiMessageAny;
        };
        return: void;
    };
};

export type BridgeApiNames = BaseApiNames<BridgeApiSurface>;

export type BridgeApiMap = BaseApiMap<BridgeApiSurface>;

export type BridgeApiMapInit = BaseApiMapInit<BridgeApiSurface>;

export type BridgeApiHandler<TName extends BridgeApiNames> = BaseApiHandler<BridgeApiSurface[TName]>;

export type BridgeApiParams<TName extends BridgeApiNames> = BaseApiParams<BridgeApiSurface[TName]>;

export type BridgeApiReturn<TName extends BridgeApiNames> = BaseApiReturn<BridgeApiSurface[TName]>;

export type BridgeApiMessage<TName extends BridgeApiNames> = (
    BridgeApiParams<TName> extends void ?
        {action: TName, params?: never} :
        {action: TName, params: BridgeApiParams<TName>}
);

export type BridgeApiMessageAny = {[name in BridgeApiNames]: BridgeApiMessage<name>}[BridgeApiNames];

export type BridgeReadyApiSurface = Pick<BridgeApiSurface, 'popupReady'>;

export type BridgeReadyApiNames = BaseApiNames<BridgeReadyApiSurface>;

export type BridgeReadyApiMap = BaseApiMap<BridgeReadyApiSurface>;

export type BridgeReadyApiMessageAny = {[name in BridgeReadyApiNames]: (
    BaseApiParams<BridgeReadyApiSurface[name]> extends void ?
        {action: name, params?: never} :
        {action: name, params: BaseApiParams<BridgeReadyApiSurface[name]>}
)}[BridgeReadyApiNames];

export type EmbeddedPopupDirectApiMessage = Display.DirectApiMessageAny;

export type NativeAnkiConnectResponse = {
    ok: boolean;
    status: number;
    data: unknown;
    answeredBy: string;
};

type BackgroundApiSurface = {
    nativeImportDictionary: {
        params: {
            uri: string;
            importDetails: DictionaryImporter.ImportDetails;
            onProgress?: DictionaryWorker.ImportProgressCallback;
        };
        return: DictionaryWorker.MessageCompleteResultSerialized;
    };
    nativeDeleteDictionary: {
        params: {
            dictionaryTitle: string;
            onProgress?: DictionaryWorker.DeleteProgressCallback;
        };
        return: void;
    };
    nativeGetDictionaryCounts: {
        params: {
            dictionaryTitles: string[];
            getTotal: boolean;
        };
        return: DictionaryDatabase.DictionaryCounts;
    };
};

type BackgroundApiExtraArgs = [sender: chrome.runtime.MessageSender];

export type BackgroundApiNames = BaseApiNames<BackgroundApiSurface>;

export type BackgroundApiMap = BaseApiMap<BackgroundApiSurface, BackgroundApiExtraArgs>;

export type BackgroundApiMapInit = BaseApiMapInit<BackgroundApiSurface, BackgroundApiExtraArgs>;

export type BackgroundApiHandler<TName extends BackgroundApiNames> = BaseApiHandler<BackgroundApiSurface[TName], BackgroundApiExtraArgs>;

export type BackgroundApiParams<TName extends BackgroundApiNames> = BaseApiParams<BackgroundApiSurface[TName]>;

export type BackgroundApiReturn<TName extends BackgroundApiNames> = BaseApiReturn<BackgroundApiSurface[TName]>;

export type BackgroundApiMessage<TName extends BackgroundApiNames> = {
    action: TName;
    params: BackgroundApiParams<TName>;
};

export type BackgroundApiMessageAny = {[name in BackgroundApiNames]: BackgroundApiMessage<name>}[BackgroundApiNames];

export type BackgroundApiResponse<TName extends BackgroundApiNames> = Core.Response<BackgroundApiReturn<TName>>;
