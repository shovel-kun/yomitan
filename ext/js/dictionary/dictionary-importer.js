/*
 * Copyright (C) 2023-2026  Yomitan Authors
 * Copyright (C) 2020-2022  Yomichan Authors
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

import * as ajvSchemas0 from '../../lib/validate-schemas.js';
import {compareRevisions} from './dictionary-data-util.js';
import {ExtensionError} from '../core/extension-error.js';
import {parseJson} from '../core/json.js';
import {toError} from '../core/to-error.js';
import {stringReverse} from '../core/utilities.js';
import {getFileExtensionFromImageMediaType, getImageMediaTypeFromFileName} from '../media/media-util.js';

const ajvSchemas = /** @type {import('dictionary-importer').CompiledSchemaValidators} */ (/** @type {unknown} */ (ajvSchemas0));
// TODO: Maybe use the no workers/streams version of https://gildas-lormeau.github.io/zip.js/
//       So that we don't need to create files and read them which is slow
// const BlobWriter = /** @type {typeof import('@zip.js/zip.js').BlobWriter} */ (/** @type {unknown} */ (BlobWriter0));
// const TextWriter = /** @type {typeof import('@zip.js/zip.js').TextWriter} */ (/** @type {unknown} */ (TextWriter0));
// const Uint8ArrayReader = /** @type {typeof import('@zip.js/zip.js').Uint8ArrayReader} */ (/** @type {unknown} */ (Uint8ArrayReader0));
// const ZipReader = /** @type {typeof import('@zip.js/zip.js').ZipReader} */ (/** @type {unknown} */ (ZipReader0));
/**
 * Native zip API (provided by the KMP host via QuickJS bindings).
 * @typedef {{
 *  listEntries: (zipUriOrPath: string) => string,
 *  readEntryText: (zipUriOrPath: string, entryName: string) => string,
 *  readEntryBase64: (zipUriOrPath: string, entryName: string) => string,
 *  getImageSize: (zipUriOrPath: string, entryName: string) => string
 * }} NativeZipApi
 */

const NATIVE_ZIP_ERROR_PREFIX = '__NATIVE_ZIP_ERROR__:';

/**
 * @returns {NativeZipApi}
 * @throws {Error}
 */
function getNativeZip() {
    const api = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));

    /**
     * @template {(...args: unknown[]) => string} T
     * @param {T} fn
     * @returns {T}
     */
    const wrap = (fn) => /** @type {T} */ ((...args) => {
        const wrappedArgs = /** @type {Parameters<T>} */ (args);
        const result = Reflect.apply(fn, void 0, wrappedArgs);
        if (typeof result === 'string' && result.startsWith(NATIVE_ZIP_ERROR_PREFIX)) {
            const message = result.slice(NATIVE_ZIP_ERROR_PREFIX.length).trim();
            throw new Error(message.length > 0 ? message : 'Native zip error');
        }
        return result;
    });

    /**
     * @param {string} name
     * @returns {(...args: unknown[]) => string}
     * @throws {Error}
     */
    const getHostFunction = (name) => {
        const value = api[name];
        if (typeof value !== 'function') {
            throw new Error('Native zip bindings not available');
        }
        return /** @type {(...args: unknown[]) => string} */ (value);
    };

    /** @type {NativeZipApi} */
    return {
        listEntries: wrap(getHostFunction('_nativeZipListEntries').bind(api)),
        readEntryText: wrap(getHostFunction('_nativeZipReadEntryText').bind(api)),
        readEntryBase64: wrap(getHostFunction('_nativeZipReadEntryBase64').bind(api)),
        getImageSize: wrap(getHostFunction('_nativeZipGetImageSize').bind(api)),
    };
}

/**
 * @template T
 * @param {string} text
 * @param {T} fallback
 * @returns {T}
 */
function safeJsonParse(text, fallback) {
    try {
        return /** @type {T} */ (parseJson(text));
    } catch {
        return fallback;
    }
}

const INDEX_FILE_NAME = 'index.json';

export class DictionaryImporter {
    /**
     * @param {import('dictionary-importer-media-loader').GenericMediaLoader} mediaLoader
     * @param {import('dictionary-importer').OnProgressCallback} [onProgress]
     */
    constructor(mediaLoader, onProgress) {
        /** @type {import('dictionary-importer-media-loader').GenericMediaLoader} */
        this._mediaLoader = mediaLoader;
        /** @type {import('dictionary-importer').OnProgressCallback} */
        this._onProgress = typeof onProgress === 'function' ? onProgress : () => {};
        /** @type {import('dictionary-importer').ProgressData} */
        this._progressData = this._createProgressData();
        /** @type {string} */
        this._archiveUri = '';
    }

    /**
     * @param {import('./dictionary-database.js').DictionaryDatabase} dictionaryDatabase
     * @param {string} archiveUri
     * @param {import('dictionary-importer').ImportDetails} details
     * @returns {Promise<import('dictionary-importer').ImportResult>}
     */
    async importDictionary(dictionaryDatabase, archiveUri, details) {
        if (!dictionaryDatabase) {
            throw new Error('Invalid database');
        }
        if (!dictionaryDatabase.isPrepared()) {
            throw new Error('Database is not ready');
        }

        /** @type {string} */
        this._archiveUri = archiveUri;

        this._progressReset();


        try {
        // Read archive
            const fileMap = await this._getFilesFromArchive(archiveUri);
            const index = await this._readAndValidateIndex(fileMap);

            const dictionaryTitle = index.title;
            const version = /** @type {import('dictionary-data').IndexVersion} */ (index.version);

            // Verify database is not already imported
            if (await dictionaryDatabase.dictionaryExists(dictionaryTitle)) {
                return {
                    errors: [new Error(`Dictionary ${dictionaryTitle} is already imported, skipped it.`)],
                    result: null,
                };
            }

            // Load schemas
            this._progressNextStep(0);
            const dataBankSchemas = this._getDataBankSchemas(version);

            // Files
            /** @type {import('dictionary-importer').QueryDetails} */
            const queryDetails = [
                ['termFiles', /^term_bank_(\d+)\.json$/],
                ['termMetaFiles', /^term_meta_bank_(\d+)\.json$/],
                ['kanjiFiles', /^kanji_bank_(\d+)\.json$/],
                ['kanjiMetaFiles', /^kanji_meta_bank_(\d+)\.json$/],
                ['tagFiles', /^tag_bank_(\d+)\.json$/],
            ];
            const {termFiles, termMetaFiles, kanjiFiles, kanjiMetaFiles, tagFiles} = Object.fromEntries(this._getArchiveFiles(fileMap, queryDetails));

            // We stream-convert and bulk-insert in chunks to avoid retaining huge in-memory arrays
            // (QuickJS OOMs on large dictionaries when building full term/kanji lists).
            const prefixWildcardsSupported = !!details.prefixWildcardsSupported;

            /** @type {Error[]} */
            const errors = [];
            const maxTransactionLength = 2000;

            /** @type {Map<string, import('dictionary-database').MediaDataArrayBufferContent | import('dictionary-database').MediaDataStringContent>} */
            const media = new Map();
            /** @type {import('dictionary-importer').ImportRequirementContext} */
            const eagerContext = {fileMap, media};

            /** @type {Map<string, number>} */
            const termMetaCountsByMode = new Map();
            /** @type {Map<string, number>} */
            const kanjiMetaCountsByMode = new Map();
            let termCount = 0;
            let kanjiCount = 0;
            let tagCount = 0;

            /**
             * @template {import('dictionary-database').ObjectStoreName} T
             * @param {T} objectStoreName
             * @param {import('dictionary-database').ObjectStoreData<T>[]} batch
             */
            const bulkAddBatch = async (objectStoreName, batch) => {
                if (batch.length === 0) { return; }
                try {
                    await dictionaryDatabase.bulkAdd(objectStoreName, batch, 0, batch.length);
                } catch (e) {
                    errors.push(toError(e));
                }
            };

            /**
             * @param {import('dictionary-importer').CompiledSchemaName} schemaName
             * @param {string} fileName
             * @returns {unknown}
             * @throws {Error}
             */
            const readAndParseJsonFile = (schemaName, fileName) => {
                let contentText = getNativeZip().readEntryText(this._archiveUri, fileName);
                let parsed;
                try {
                    parsed = parseJson(contentText);
                } catch (error) {
                    if (error instanceof Error) {
                        throw new Error(error.message + ` in '${fileName}'`);
                    }
                    throw error;
                } finally {
                // Reduce peak live memory.
                    contentText = '';
                }

                const schema = ajvSchemas[schemaName];
                if (!schema(parsed)) {
                    throw this._formatAjvSchemaError(schema, fileName);
                }
                return parsed;
            };

            /**
             * @param {import('dictionary-database').DatabaseTermEntry} entry
             */
            const finalizeTermEntry = async (entry) => {
                if (prefixWildcardsSupported) {
                    entry.expressionReverse = stringReverse(entry.expression);
                    entry.readingReverse = stringReverse(entry.reading);
                }

                const glossaryList = entry.glossary;
                for (let j = 0, jj = glossaryList.length; j < jj; ++j) {
                    const glossary = glossaryList[j];
                    if (typeof glossary !== 'object' || glossary === null || Array.isArray(glossary)) { continue; }
                    glossaryList[j] = await this._formatDictionaryTermGlossaryObjectEager(eagerContext, glossary, entry);
                }
            };

            // Load data (streamed)
            this._progressNextStep(termFiles.length + termMetaFiles.length + kanjiFiles.length + kanjiMetaFiles.length + tagFiles.length);

            {
            /** @type {import('dictionary-database').DatabaseTermEntry[]} */
                let batch = [];
                for (const file of termFiles) {
                    const fileName = file.filename;
                    const parsed = readAndParseJsonFile(dataBankSchemas[0], fileName);
                    this._progressData.index += 1;
                    this._progress();

                    if (!Array.isArray(parsed)) { continue; }
                    const entries = /** @type {import('dictionary-data').TermV1[]|import('dictionary-data').TermV3[]} */ (parsed);
                    for (let i = 0, ii = entries.length; i < ii; ++i) {
                        const raw = entries[i];
                        // Help GC: drop references to processed raw entries.
                        entries[i] = /** @type {any} */ (null);
                        const entry = (
                        version === 1 ?
                            this._convertTermBankEntryV1(/** @type {import('dictionary-data').TermV1} */ (raw), dictionaryTitle) :
                            this._convertTermBankEntryV3(/** @type {import('dictionary-data').TermV3} */ (raw), dictionaryTitle)
                        );
                        await finalizeTermEntry(entry);
                        batch.push(entry);
                        ++termCount;
                        if (batch.length >= maxTransactionLength) {
                            await bulkAddBatch('terms', batch);
                            batch = [];
                        }
                    }
                }
                await bulkAddBatch('terms', batch);
            }

            {
            /** @type {import('dictionary-database').DatabaseTermMeta[]} */
                let batch = [];
                for (const file of termMetaFiles) {
                    const fileName = file.filename;
                    const parsed = readAndParseJsonFile(dataBankSchemas[1], fileName);
                    this._progressData.index += 1;
                    this._progress();

                    if (!Array.isArray(parsed)) { continue; }
                    const entries = /** @type {import('dictionary-data').TermMeta[]} */ (parsed);
                    for (let i = 0, ii = entries.length; i < ii; ++i) {
                        const raw = entries[i];
                        entries[i] = /** @type {any} */ (null);
                        const entry = this._convertTermMetaBankEntry(raw, dictionaryTitle);
                        batch.push(entry);
                        const mode = entry.mode;
                        termMetaCountsByMode.set(mode, (termMetaCountsByMode.get(mode) ?? 0) + 1);
                        if (batch.length >= maxTransactionLength) {
                            await bulkAddBatch('termMeta', batch);
                            batch = [];
                        }
                    }
                }
                await bulkAddBatch('termMeta', batch);
            }

            {
            /** @type {import('dictionary-database').DatabaseKanjiEntry[]} */
                let batch = [];
                for (const file of kanjiFiles) {
                    const fileName = file.filename;
                    const parsed = readAndParseJsonFile(dataBankSchemas[2], fileName);
                    this._progressData.index += 1;
                    this._progress();

                    if (!Array.isArray(parsed)) { continue; }
                    const entries = /** @type {import('dictionary-data').KanjiV1[]|import('dictionary-data').KanjiV3[]} */ (parsed);
                    for (let i = 0, ii = entries.length; i < ii; ++i) {
                        const raw = entries[i];
                        entries[i] = /** @type {any} */ (null);
                        batch.push(
                        version === 1 ?
                            this._convertKanjiBankEntryV1(/** @type {import('dictionary-data').KanjiV1} */ (raw), dictionaryTitle) :
                            this._convertKanjiBankEntryV3(/** @type {import('dictionary-data').KanjiV3} */ (raw), dictionaryTitle),
                        );
                        ++kanjiCount;
                        if (batch.length >= maxTransactionLength) {
                            await bulkAddBatch('kanji', batch);
                            batch = [];
                        }
                    }
                }
                await bulkAddBatch('kanji', batch);
            }

            {
            /** @type {import('dictionary-database').DatabaseKanjiMeta[]} */
                let batch = [];
                for (const file of kanjiMetaFiles) {
                    const fileName = file.filename;
                    const parsed = readAndParseJsonFile(dataBankSchemas[3], fileName);
                    this._progressData.index += 1;
                    this._progress();

                    if (!Array.isArray(parsed)) { continue; }
                    const entries = /** @type {import('dictionary-data').KanjiMeta[]} */ (parsed);
                    for (let i = 0, ii = entries.length; i < ii; ++i) {
                        const raw = entries[i];
                        entries[i] = /** @type {any} */ (null);
                        const entry = this._convertKanjiMetaBankEntry(raw, dictionaryTitle);
                        batch.push(entry);
                        const mode = entry.mode;
                        kanjiMetaCountsByMode.set(mode, (kanjiMetaCountsByMode.get(mode) ?? 0) + 1);
                        if (batch.length >= maxTransactionLength) {
                            await bulkAddBatch('kanjiMeta', batch);
                            batch = [];
                        }
                    }
                }
                await bulkAddBatch('kanjiMeta', batch);
            }

            {
            /** @type {import('dictionary-database').Tag[]} */
                let batch = [];
                for (const file of tagFiles) {
                    const fileName = file.filename;
                    const parsed = readAndParseJsonFile(dataBankSchemas[4], fileName);
                    this._progressData.index += 1;
                    this._progress();

                    if (!Array.isArray(parsed)) { continue; }
                    const entries = /** @type {import('dictionary-data').Tag[]} */ (parsed);
                    for (let i = 0, ii = entries.length; i < ii; ++i) {
                        const raw = entries[i];
                        entries[i] = /** @type {any} */ (null);
                        batch.push(this._convertTagBankEntry(raw, dictionaryTitle));
                        ++tagCount;
                        if (batch.length >= maxTransactionLength) {
                            await bulkAddBatch('tagMeta', batch);
                            batch = [];
                        }
                    }
                }

                // Old index format tags are stored in index.tagMeta (object).
                const {tagMeta} = index;
                if (typeof tagMeta === 'object' && tagMeta !== null) {
                    for (const [name, value] of Object.entries(tagMeta)) {
                        const {category, order, notes, score} = value;
                        batch.push({name, category, order, notes, score, dictionary: dictionaryTitle});
                        ++tagCount;
                        if (batch.length >= maxTransactionLength) {
                            await bulkAddBatch('tagMeta', batch);
                            batch = [];
                        }
                    }
                }

                await bulkAddBatch('tagMeta', batch);
            }

            // Media collected during eager glossary formatting.
            const mediaList = [...media.values()];

            /** @type {import('dictionary-importer').SummaryCounts} */
            const counts = {
                terms: {total: termCount},
                termMeta: this._getMetaCountsFromMap(termMetaCountsByMode),
                kanji: {total: kanjiCount},
                kanjiMeta: this._getMetaCountsFromMap(kanjiMetaCountsByMode),
                tagMeta: {total: tagCount},
                media: {total: mediaList.length},
            };

            const yomitanVersion = details.yomitanVersion;
            /** @type {import('dictionary-importer').SummaryDetails} */
            const summaryDetails = {prefixWildcardsSupported, counts, styles: '', yomitanVersion, importSuccess: true};

            // Read styles.css if present
            const stylesFileName = 'styles.css';
            const stylesFile = fileMap.get(stylesFileName);
            let styles = '';
            if (typeof stylesFile !== 'undefined') {
                styles = getNativeZip().readEntryText(this._archiveUri, stylesFileName);
                const cssErrors = this._validateCss(styles);
                if (cssErrors.length > 0) {
                    return {
                        errors: cssErrors,
                        result: null,
                    };
                }
            }

            // Update summaryDetails with styles
            summaryDetails.styles = styles;

            const summary = this._createSummary(dictionaryTitle, version, index, summaryDetails);
            await dictionaryDatabase.bulkAdd('dictionaries', [summary], 0, 1);

            // Add media last (usually far smaller than term data; already deduped).
            this._progressNextStep(mediaList.length);
            for (let i = 0, ii = mediaList.length; i < ii; i += maxTransactionLength) {
                const count = Math.min(maxTransactionLength, ii - i);
                try {
                    await dictionaryDatabase.bulkAdd('media', mediaList, i, count);
                } catch (e) {
                    errors.push(toError(e));
                }
                this._progressData.index = i + count;
                this._progress();
            }

            return {result: summary, errors};
        } finally {
            // NOP (native zip does not extract to disk)
        }
    }

    /**
     * @param {string} archiveContent Base64 encoded string
     * @returns {Promise<import('dictionary-importer').ArchiveFileMap>}
     */
    async _getFilesFromArchive(archiveContent) {
        const nativeZip = getNativeZip();
        /** @type {string[]} */
        const entries = safeJsonParse(nativeZip.listEntries(archiveContent), []);

        /** @type {import('dictionary-importer').ArchiveFileMap} */
        const fileMap = new Map();
        for (const name of entries) {
            fileMap.set(name, {filename: name});
        }
        return fileMap;

        // const zipFileReader = new Uint8ArrayReader(new Uint8Array(archiveContent));
        // const zipReader = new ZipReader(zipFileReader);
        // const zipEntries = await zipReader.getEntries();
        // /** @type {import('dictionary-importer').ArchiveFileMap} */
        // const fileMap = new Map();
        // for (const entry of zipEntries) {
        //     fileMap.set(entry.filename, entry);
        // }
        // return fileMap;
    }

    /**
     * @param {import('dictionary-importer').ArchiveFileMap} fileMap
     * @returns {?string}
     */
    _findRedundantDirectories(fileMap) {
        let indexPath = '';
        for (const file of fileMap) {
            if (file[0].replace(/.*\//, '') === INDEX_FILE_NAME) {
                indexPath = file[0];
            }
        }
        const redundantDirectoriesRegex = new RegExp(`.*(?=${INDEX_FILE_NAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`);
        const redundantDirectories = indexPath.match(redundantDirectoriesRegex);
        return redundantDirectories ? redundantDirectories[0] : null;
    }

    /**
     * @param {import('dictionary-importer').ArchiveFileMap} fileMap
     * @returns {Promise<import('dictionary-data').Index>}
     * @throws {Error}
     */
    async _readAndValidateIndex(fileMap) {
        const nativeZip = getNativeZip();
        const indexFileName = 'index.json';
        const indexFile = fileMap.get(indexFileName);
        if (typeof indexFile === 'undefined') {
            const redundantDirectories = this._findRedundantDirectories(fileMap);
            if (redundantDirectories) {
                throw new Error('Dictionary index found nested in redundant directories: "' + redundantDirectories + '" when it must be in the archive\'s root directory');
            }
            throw new Error('No dictionary index found in archive');
        }
        // const indexFile2 = /** @type {import('@zip.js/zip.js').Entry} */ (indexFile);

        const indexContent = nativeZip.readEntryText(this._archiveUri, indexFileName);
        const index = /** @type {unknown} */ (parseJson(indexContent));

        if (!ajvSchemas.dictionaryIndex(index)) {
            throw this._formatAjvSchemaError(ajvSchemas.dictionaryIndex, INDEX_FILE_NAME);
        }

        const validIndex = /** @type {import('dictionary-data').Index} */ (index);

        const version = typeof validIndex.format === 'number' ? validIndex.format : validIndex.version;
        validIndex.version = version;

        const {title, revision} = validIndex;
        if (typeof version !== 'number' || !title || !revision) {
            throw new Error('Unrecognized dictionary format');
        }

        return validIndex;
    }

    /**
     * @returns {import('dictionary-importer').ProgressData}
     */
    _createProgressData() {
        return {
            index: 0,
            count: 0,
        };
    }

    /** */
    _progressReset() {
        this._progressData = this._createProgressData();
        this._progress(true);
    }

    /**
     * @param {number} count
     */
    _progressNextStep(count) {
        this._progressData.index = 0;
        this._progressData.count = count;
        this._progress(true);
    }

    /**
     * @param {boolean} nextStep
     */
    _progress(nextStep = false) {
        this._onProgress({...this._progressData, nextStep});
    }

    /**
     * @param {string} dictionaryTitle
     * @param {number} version
     * @param {import('dictionary-data').Index} index
     * @param {import('dictionary-importer').SummaryDetails} details
     * @returns {import('dictionary-importer').Summary}
     * @throws {Error}
     */
    _createSummary(dictionaryTitle, version, index, details) {
        const indexSequenced = index.sequenced;
        const {prefixWildcardsSupported, counts, styles, importSuccess} = details;
        /** @type {import('dictionary-importer').Summary} */
        const summary = {
            title: dictionaryTitle,
            revision: index.revision,
            sequenced: typeof indexSequenced === 'boolean' && indexSequenced,
            version,
            importDate: Date.now(),
            prefixWildcardsSupported,
            counts,
            styles,
            importSuccess,
        };

        const {minimumYomitanVersion, author, url, description, attribution, frequencyMode, isUpdatable, sourceLanguage, targetLanguage} = index;
        if (typeof minimumYomitanVersion === 'string') {
            if (details.yomitanVersion === '0.0.0.0') {
                // Running a development version of Yomitan
            } else if (compareRevisions(details.yomitanVersion, minimumYomitanVersion)) {
                throw new Error(`Dictionary is incompatible with this version of Yomitan (${details.yomitanVersion}; minimum required: ${minimumYomitanVersion})`);
            }
            summary.minimumYomitanVersion = minimumYomitanVersion;
        }
        if (typeof author === 'string') { summary.author = author; }
        if (typeof url === 'string') { summary.url = url; }
        if (typeof description === 'string') { summary.description = description; }
        if (typeof attribution === 'string') { summary.attribution = attribution; }
        if (typeof frequencyMode === 'string') { summary.frequencyMode = frequencyMode; }
        if (typeof sourceLanguage === 'string') { summary.sourceLanguage = sourceLanguage; }
        if (typeof targetLanguage === 'string') { summary.targetLanguage = targetLanguage; }
        if (typeof isUpdatable === 'boolean') {
            const {indexUrl, downloadUrl} = index;
            if (!isUpdatable || !this._validateUrl(indexUrl) || !this._validateUrl(downloadUrl)) {
                throw new Error('Invalid index data for updatable dictionary');
            }
            summary.isUpdatable = isUpdatable;
            summary.indexUrl = indexUrl;
            summary.downloadUrl = downloadUrl;
        }
        return summary;
    }

    /**
     * @param {string|undefined} string
     * @returns {boolean}
     */
    _validateUrl(string) {
        if (typeof string !== 'string') {
            return false;
        }

        let url;
        try {
            url = new URL(string);
        } catch (_) {
            return false;
        }

        return url.protocol === 'http:' || url.protocol === 'https:';
    }

    /**
     * @param {import('ajv').ValidateFunction} schema
     * @param {string} fileName
     * @returns {ExtensionError}
     */
    _formatAjvSchemaError(schema, fileName) {
        const e = new ExtensionError(`Dictionary has invalid data in '${fileName}' '${JSON.stringify(schema.errors)}'`);
        e.data = schema.errors;
        return e;
    }

    /**
     * @param {number} version
     * @returns {import('dictionary-importer').CompiledSchemaNameArray}
     */
    _getDataBankSchemas(version) {
        const termBank = (
            version === 1 ?
            'dictionaryTermBankV1' :
            'dictionaryTermBankV3'
        );
        const termMetaBank = 'dictionaryTermMetaBankV3';
        const kanjiBank = (
            version === 1 ?
            'dictionaryKanjiBankV1' :
            'dictionaryKanjiBankV3'
        );
        const kanjiMetaBank = 'dictionaryKanjiMetaBankV3';
        const tagBank = 'dictionaryTagBankV3';

        return [termBank, termMetaBank, kanjiBank, kanjiMetaBank, tagBank];
    }

    /**
     * @param {string} css
     * @returns {Error[]}
     */
    _validateCss(css) {
        return css ? [] : [new Error('No styles found')];
    }

    /**
     * @param {import('dictionary-data').TermGlossaryText|import('dictionary-data').TermGlossaryImage|import('dictionary-data').TermGlossaryStructuredContent} data
     * @param {import('dictionary-database').DatabaseTermEntry} entry
     * @param {import('dictionary-importer').ImportRequirement[]} requirements
     * @returns {import('dictionary-data').TermGlossary}
     * @throws {Error}
     */
    _formatDictionaryTermGlossaryObject(data, entry, requirements) {
        switch (data.type) {
            case 'text':
                return data.text;
            case 'image':
                return this._formatDictionaryTermGlossaryImage(data, entry, requirements);
            case 'structured-content':
                return this._formatStructuredContent(data, entry, requirements);
            default:
                throw new Error(`Unhandled data type: ${/** @type {import('core').SerializableObject} */ (data).type}`);
        }
    }

    /**
     * @param {import('dictionary-data').TermGlossaryImage} data
     * @param {import('dictionary-database').DatabaseTermEntry} entry
     * @param {import('dictionary-importer').ImportRequirement[]} requirements
     * @returns {import('dictionary-data').TermGlossaryImage}
     */
    _formatDictionaryTermGlossaryImage(data, entry, requirements) {
        /** @type {import('dictionary-data').TermGlossaryImage} */
        const target = {
            type: 'image',
            path: '', // Will be populated during requirement resolution
        };
        requirements.push({type: 'image', target, source: data, entry});
        return target;
    }

    /**
     * @param {import('dictionary-data').TermGlossaryStructuredContent} data
     * @param {import('dictionary-database').DatabaseTermEntry} entry
     * @param {import('dictionary-importer').ImportRequirement[]} requirements
     * @returns {import('dictionary-data').TermGlossaryStructuredContent}
     */
    _formatStructuredContent(data, entry, requirements) {
        const content = this._prepareStructuredContent(data.content, entry, requirements);
        return {
            type: 'structured-content',
            content,
        };
    }

    /**
     * @param {import('structured-content').Content} content
     * @param {import('dictionary-database').DatabaseTermEntry} entry
     * @param {import('dictionary-importer').ImportRequirement[]} requirements
     * @returns {import('structured-content').Content}
     */
    _prepareStructuredContent(content, entry, requirements) {
        if (typeof content === 'string' || !(typeof content === 'object' && content !== null)) {
            return content;
        }
        if (Array.isArray(content)) {
            for (let i = 0, ii = content.length; i < ii; ++i) {
                content[i] = this._prepareStructuredContent(content[i], entry, requirements);
            }
            return content;
        }
        const {tag} = content;
        switch (tag) {
            case 'img':
                return this._prepareStructuredContentImage(content, entry, requirements);
        }
        const childContent = content.content;
        if (typeof childContent !== 'undefined') {
            content.content = this._prepareStructuredContent(childContent, entry, requirements);
        }
        return content;
    }

    /**
     * @param {import('structured-content').ImageElement} content
     * @param {import('dictionary-database').DatabaseTermEntry} entry
     * @param {import('dictionary-importer').ImportRequirement[]} requirements
     * @returns {import('structured-content').ImageElement}
     */
    _prepareStructuredContentImage(content, entry, requirements) {
        /** @type {import('structured-content').ImageElement} */
        const target = {
            tag: 'img',
            path: '', // Will be populated during requirement resolution
        };
        requirements.push({type: 'structured-content-image', target, source: content, entry});
        return target;
    }

    /**
     * @param {import('dictionary-importer').ImportRequirement[]} requirements
     * @param {import('dictionary-importer').ArchiveFileMap} fileMap
     * @returns {Promise<{media: (import('dictionary-database').MediaDataArrayBufferContent | import('dictionary-database').MediaDataStringContent)[]}>}
     */
    async _resolveAsyncRequirements(requirements, fileMap) {
        /** @type {Map<string, import('dictionary-database').MediaDataArrayBufferContent | import('dictionary-database').MediaDataStringContent>} */
        const media = new Map();
        /** @type {import('dictionary-importer').ImportRequirementContext} */
        const context = {fileMap, media};

        for (const requirement of requirements) {
            await this._resolveAsyncRequirement(context, requirement);
        }

        return {
            media: [...media.values()],
        };
    }

    /**
     * @param {import('dictionary-importer').ImportRequirementContext} context
     * @param {import('dictionary-importer').ImportRequirement} requirement
     */
    async _resolveAsyncRequirement(context, requirement) {
        switch (requirement.type) {
            case 'image':
                await this._resolveDictionaryTermGlossaryImage(
                    context,
                    requirement.target,
                    requirement.source,
                    requirement.entry,
                );
                break;
            case 'structured-content-image':
                await this._resolveStructuredContentImage(
                    context,
                    requirement.target,
                    requirement.source,
                    requirement.entry,
                );
                break;
            default:
                return;
        }
    }

    /**
     * @param {import('dictionary-importer').ImportRequirementContext} context
     * @param {import('dictionary-data').TermGlossaryImage} target
     * @param {import('dictionary-data').TermGlossaryImage} source
     * @param {import('dictionary-database').DatabaseTermEntry} entry
     */
    async _resolveDictionaryTermGlossaryImage(context, target, source, entry) {
        await this._createImageData(context, target, source, entry);
    }

    /**
     * @param {import('dictionary-importer').ImportRequirementContext} context
     * @param {import('structured-content').ImageElement} target
     * @param {import('structured-content').ImageElement} source
     * @param {import('dictionary-database').DatabaseTermEntry} entry
     */
    async _resolveStructuredContentImage(context, target, source, entry) {
        const {
            verticalAlign,
            border,
            borderRadius,
            sizeUnits,
        } = source;
        await this._createImageData(context, target, source, entry);
        if (typeof verticalAlign === 'string') { target.verticalAlign = verticalAlign; }
        if (typeof border === 'string') { target.border = border; }
        if (typeof borderRadius === 'string') { target.borderRadius = borderRadius; }
        if (typeof sizeUnits === 'string') { target.sizeUnits = sizeUnits; }
    }

    /**
     * @param {import('dictionary-importer').ImportRequirementContext} context
     * @param {import('structured-content').ImageElementBase} target
     * @param {import('structured-content').ImageElementBase} source
     * @param {import('dictionary-database').DatabaseTermEntry} entry
     */
    async _createImageData(context, target, source, entry) {
        const {
            path,
            width: preferredWidth,
            height: preferredHeight,
            title,
            alt,
            description,
            pixelated,
            imageRendering,
            appearance,
            background,
            collapsed,
            collapsible,
        } = source;
        const {width, height} = await this._getImageMedia(context, path, entry);
        target.path = path;
        target.width = width;
        target.height = height;
        if (typeof preferredWidth === 'number') {
            target.preferredWidth = preferredWidth;
        }
        if (typeof preferredHeight === 'number') {
            target.preferredHeight = preferredHeight;
        }
        if (typeof title === 'string') {
            target.title = title;
        }
        if (typeof alt === 'string') {
            target.alt = alt;
        }
        if (typeof description === 'string') {
            target.description = description;
        }
        if (typeof pixelated === 'boolean') {
            target.pixelated = pixelated;
        }
        if (typeof imageRendering === 'string') {
            target.imageRendering = imageRendering;
        }
        if (typeof appearance === 'string') {
            target.appearance = appearance;
        }
        if (typeof background === 'boolean') {
            target.background = background;
        }
        if (typeof collapsed === 'boolean') {
            target.collapsed = collapsed;
        }
        if (typeof collapsible === 'boolean') {
            target.collapsible = collapsible;
        }
    }

    /**
     * @param {import('dictionary-importer').ImportRequirementContext} context
     * @param {string} path
     * @param {import('dictionary-database').DatabaseTermEntry} entry
     * @returns {Promise<import('dictionary-database').MediaDataArrayBufferContent | import('dictionary-database').MediaDataStringContent>}
     */
    async _getImageMedia(context, path, entry) {
        const {media} = context;
        const {dictionary} = entry;

        /**
         * @param {string} message
         * @returns {Error}
         */
        const createError = (message) => {
            const {expression, reading} = entry;
            const readingSource = reading.length > 0 ? ` (${reading})` : '';
            return new Error(`${message} at path ${JSON.stringify(path)} for ${expression}${readingSource} in ${dictionary}`);
        };

        // Check if already added
        /** @type {import('dictionary-database').MediaDataArrayBufferContent | import('dictionary-database').MediaDataStringContent | undefined} */
        let mediaData = media.get(path);
        if (typeof mediaData !== 'undefined') {
            if (getFileExtensionFromImageMediaType(mediaData.mediaType) === null) {
                throw createError('Media file is not a valid image');
            }
            return mediaData;
        }

        // Find file in archive
        const file = context.fileMap.get(path);
        if (typeof file === 'undefined') {
            throw createError('Could not find image');
        }

        // Load file content
        let content;
        try {
            content = getNativeZip().readEntryBase64(this._archiveUri, path);
        } catch (e) {
            throw createError('Could not read image file');
        }

        const mediaType = getImageMediaTypeFromFileName(path);
        if (mediaType === null) {
            throw createError('Could not determine media type for image');
        }

        // Load image data
        let width;
        let height;

        try {
            const isSvg = path.toLowerCase().endsWith('.svg');

            if (isSvg) {
                const svgXML = getNativeZip().readEntryText(this._archiveUri, path);

                const svgDimensions = this._getSVGDimensions(svgXML);
                if (svgDimensions) {
                    width = svgDimensions.width;
                    height = svgDimensions.height;
                } else {
                    throw createError('Could not extract SVG dimensions');
                }
            } else {
                const size = safeJsonParse(getNativeZip().getImageSize(this._archiveUri, path), {width: 0, height: 0});
                width = size.width;
                height = size.height;
            }
        } catch (error) {
            throw createError('Could not load image');
        }

        // Create image data
        mediaData = {
            dictionary,
            path,
            mediaType,
            width,
            height,
            content,
        };
        media.set(path, mediaData);

        return mediaData;
    }


    /**
     * @param {string} svgString
     * @returns {{width: number, height: number, source: 'width/height' | 'viewBox'} | null}
     */
    _getSVGDimensions(svgString) {
        const svgTagMatch = /<svg\b[^>]*>/i.exec(svgString);
        if (!svgTagMatch) { return null; }
        const tag = svgTagMatch[0];

        const widthMatch = /\bwidth\s*=\s*["']([^"']+)["']/i.exec(tag);
        const heightMatch = /\bheight\s*=\s*["']([^"']+)["']/i.exec(tag);
        if (widthMatch && heightMatch) {
            const width = Number.parseFloat(widthMatch[1]);
            const height = Number.parseFloat(heightMatch[1]);
            if (Number.isFinite(width) && Number.isFinite(height)) {
                return {width, height, source: 'width/height'};
            }
        }

        const viewBoxMatch = /\bviewBox\s*=\s*["']([^"']+)["']/i.exec(tag);
        if (viewBoxMatch) {
            const parts = viewBoxMatch[1].trim().split(/\s+/);
            if (parts.length === 4) {
                const vbWidth = Number.parseFloat(parts[2]);
                const vbHeight = Number.parseFloat(parts[3]);
                if (Number.isFinite(vbWidth) && Number.isFinite(vbHeight)) {
                    return {width: vbWidth, height: vbHeight, source: 'viewBox'};
                }
            }
        }

        return null;
    }

    /**
     * @param {import('dictionary-data').TermV1} entry
     * @param {string} dictionary
     * @returns {import('dictionary-database').DatabaseTermEntry}
     */
    _convertTermBankEntryV1(entry, dictionary) {
        let [expression, reading, definitionTags, rules, score, ...glossary] = entry;
        reading = reading.length > 0 ? reading : expression;
        return {expression, reading, definitionTags, rules, score, glossary, dictionary};
    }

    /**
     * @param {import('dictionary-data').TermV3} entry
     * @param {string} dictionary
     * @returns {import('dictionary-database').DatabaseTermEntry}
     */
    _convertTermBankEntryV3(entry, dictionary) {
        let [expression, reading, definitionTags, rules, score, glossary, sequence, termTags] = entry;
        reading = reading.length > 0 ? reading : expression;
        return {expression, reading, definitionTags, rules, score, glossary, sequence, termTags, dictionary};
    }

    /**
     * @param {import('dictionary-data').TermMeta} entry
     * @param {string} dictionary
     * @returns {import('dictionary-database').DatabaseTermMeta}
     */
    _convertTermMetaBankEntry(entry, dictionary) {
        const [expression, mode, data] = entry;
        return /** @type {import('dictionary-database').DatabaseTermMeta} */ ({expression, mode, data, dictionary});
    }

    /**
     * @param {import('dictionary-data').KanjiV1} entry
     * @param {string} dictionary
     * @returns {import('dictionary-database').DatabaseKanjiEntry}
     */
    _convertKanjiBankEntryV1(entry, dictionary) {
        const [character, onyomi, kunyomi, tags, ...meanings] = entry;
        return {character, onyomi, kunyomi, tags, meanings, dictionary};
    }

    /**
     * @param {import('dictionary-data').KanjiV3} entry
     * @param {string} dictionary
     * @returns {import('dictionary-database').DatabaseKanjiEntry}
     */
    _convertKanjiBankEntryV3(entry, dictionary) {
        const [character, onyomi, kunyomi, tags, meanings, stats] = entry;
        return {character, onyomi, kunyomi, tags, meanings, stats, dictionary};
    }

    /**
     * @param {import('dictionary-data').KanjiMeta} entry
     * @param {string} dictionary
     * @returns {import('dictionary-database').DatabaseKanjiMeta}
     */
    _convertKanjiMetaBankEntry(entry, dictionary) {
        const [character, mode, data] = entry;
        return {character, mode, data, dictionary};
    }

    /**
     * @param {import('dictionary-data').Tag} entry
     * @param {string} dictionary
     * @returns {import('dictionary-database').Tag}
     */
    _convertTagBankEntry(entry, dictionary) {
        const [name, category, order, notes, score] = entry;
        return {name, category, order, notes, score, dictionary};
    }

    /**
     * @param {import('dictionary-data').Index} index
     * @param {import('dictionary-database').Tag[]} results
     * @param {string} dictionary
     */
    _addOldIndexTags(index, results, dictionary) {
        const {tagMeta} = index;
        if (typeof tagMeta !== 'object' || tagMeta === null) { return; }
        for (const [name, value] of Object.entries(tagMeta)) {
            const {category, order, notes, score} = value;
            results.push({name, category, order, notes, score, dictionary});
        }
    }

    /**
     * @param {import('dictionary-importer').ArchiveFileMap} fileMap
     * @param {import('dictionary-importer').QueryDetails} queryDetails
     * @returns {import('dictionary-importer').QueryResult}
     */
    _getArchiveFiles(fileMap, queryDetails) {
        /** @type {import('dictionary-importer').QueryResult} */
        const results = new Map();

        for (const [fileType] of queryDetails) {
            results.set(fileType, []);
        }

        for (const [fileName, fileEntry] of fileMap.entries()) {
            for (const [fileType, fileNameFormat] of queryDetails) {
                if (!fileNameFormat.test(fileName)) { continue; }
                const entries = results.get(fileType);

                if (typeof entries !== 'undefined') {
                    entries.push(fileEntry);
                    break;
                }
            }
        }
        return results;
    }

    /**
     * @template [TEntry=unknown]
     * @template [TResult=unknown]
     * @param {import('dictionary-importer').ArchiveEntry[]} files
     * @param {(entry: TEntry, dictionaryTitle: string) => TResult} convertEntry
     * @param {string} dictionaryTitle
     * @returns {Promise<TResult[]>}
     */
    async _readFileSequence(files, convertEntry, dictionaryTitle) {
        const results = [];
        for (const file of files) {
            const content = getNativeZip().readEntryText(this._archiveUri, file.filename);
            let entries;

            try {
                /** @type {unknown} */
                entries = parseJson(content);
            } catch (error) {
                if (error instanceof Error) {
                    throw new Error(error.message + ` in '${file.filename}'`);
                }
            }

            if (Array.isArray(entries)) {
                for (const entry of /** @type {TEntry[]} */ (entries)) {
                    results.push(convertEntry(entry, dictionaryTitle));
                }
            }
        }
        return results;
    }

    /**
     * @param {Map<string, number>} countsByMode
     * @returns {import('dictionary-importer').SummaryMetaCount}
     */
    _getMetaCountsFromMap(countsByMode) {
        /** @type {import('dictionary-importer').SummaryMetaCount} */
        const counts = {total: 0};
        for (const [mode, count] of countsByMode.entries()) {
            counts.total += count;
            if (!Object.prototype.hasOwnProperty.call(counts, mode)) {
                counts[mode] = count;
            }
        }
        return counts;
    }

    /**
     * Eager version of glossary formatting that resolves media immediately and returns
     * a fully populated glossary value (no deferred requirements list).
     * @param {import('dictionary-importer').ImportRequirementContext} context
     * @param {import('dictionary-data').TermGlossaryText|import('dictionary-data').TermGlossaryImage|import('dictionary-data').TermGlossaryStructuredContent} data
     * @param {import('dictionary-database').DatabaseTermEntry} entry
     * @returns {Promise<import('dictionary-data').TermGlossary>}
     */
    async _formatDictionaryTermGlossaryObjectEager(context, data, entry) {
        switch (data.type) {
            case 'text':
                return data.text;
            case 'image':
            {
                /** @type {import('dictionary-data').TermGlossaryImage} */
                const target = {type: 'image', path: ''};
                await this._createImageData(context, target, data, entry);
                return target;
            }
            case 'structured-content':
            {
                const content = await this._prepareStructuredContentEager(context, data.content, entry);
                return {type: 'structured-content', content};
            }
            default:
                throw new Error(`Unhandled data type: ${/** @type {import('core').SerializableObject} */ (data).type}`);
        }
    }

    /**
     * @param {import('dictionary-importer').ImportRequirementContext} context
     * @param {import('structured-content').Content} content
     * @param {import('dictionary-database').DatabaseTermEntry} entry
     * @returns {Promise<import('structured-content').Content>}
     */
    async _prepareStructuredContentEager(context, content, entry) {
        if (typeof content === 'string' || !(typeof content === 'object' && content !== null)) {
            return content;
        }
        if (Array.isArray(content)) {
            for (let i = 0, ii = content.length; i < ii; ++i) {
                content[i] = await this._prepareStructuredContentEager(context, content[i], entry);
            }
            return content;
        }

        const tag = /** @type {import('structured-content').Element} */ (content).tag;
        if (tag === 'img') {
            const source = /** @type {import('structured-content').ImageElement} */ (content);
            /** @type {import('structured-content').ImageElement} */
            const target = {tag: 'img', path: ''};
            const {
                verticalAlign,
                border,
                borderRadius,
                sizeUnits,
            } = source;
            await this._createImageData(context, target, source, entry);
            if (typeof verticalAlign === 'string') { target.verticalAlign = verticalAlign; }
            if (typeof border === 'string') { target.border = border; }
            if (typeof borderRadius === 'string') { target.borderRadius = borderRadius; }
            if (typeof sizeUnits === 'string') { target.sizeUnits = sizeUnits; }
            return target;
        }

        const childContent = /** @type {import('structured-content').Element} */ (content).content;
        if (typeof childContent !== 'undefined') {
            /** @type {import('structured-content').Element} */ (content).content =
                await this._prepareStructuredContentEager(context, childContent, entry);
        }
        return content;
    }

    /**
     * @param {import('dictionary-database').DatabaseTermMeta[]|import('dictionary-database').DatabaseKanjiMeta[]} metaList
     * @returns {import('dictionary-importer').SummaryMetaCount}
     */
    _getMetaCounts(metaList) {
        /** @type {Map<string, number>} */
        const countsMap = new Map();
        for (const {mode} of metaList) {
            let count = countsMap.get(mode);
            count = typeof count !== 'undefined' ? count + 1 : 1;
            countsMap.set(mode, count);
        }
        /** @type {import('dictionary-importer').SummaryMetaCount} */
        const counts = {total: metaList.length};
        for (const [key, value] of countsMap.entries()) {
            if (Object.prototype.hasOwnProperty.call(counts, key)) { continue; }
            counts[key] = value;
        }
        return counts;
    }

    /**
     * @template [T=unknown]
     * @param {import('dictionary-importer').ArchiveEntry} entry
     * @param {import('@zip.js/zip.js').Writer<T>|import('@zip.js/zip.js').WritableWriter} writer
     * @returns {Promise<T>}
     */
    async _getData(entry, writer) {
        if (typeof entry.getData === 'undefined') {
            throw new Error(`Cannot read ${entry.filename}`);
        }
        return await entry.getData(writer);
    }
}
