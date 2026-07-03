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

import {BlobWriter, Uint8ArrayReader, ZipReader} from '@zip.js/zip.js';
import {Buffer} from 'node:buffer';
import {vi} from 'vitest';

/** @type {Map<string, Map<string, Buffer>>} */
const archives = new Map();
let nextArchiveId = 0;

/**
 * @param {string} source
 * @returns {Map<string, Buffer>}
 * @throws {Error}
 */
function getArchive(source) {
    const archive = archives.get(source);
    if (typeof archive === 'undefined') {
        throw new Error(`Unknown native zip source: ${source}`);
    }
    return archive;
}

/**
 * @param {string} source
 * @param {string} entryName
 * @returns {Buffer}
 * @throws {Error}
 */
function getEntry(source, entryName) {
    const archive = getArchive(source);
    const entry = archive.get(entryName);
    if (typeof entry === 'undefined') {
        throw new Error(`Unknown native zip entry: ${entryName}`);
    }
    return entry;
}

/**
 * @param {ArrayBuffer} data
 * @returns {Promise<string>}
 */
export async function createNativeZipArchiveSource(data) {
    const zipReader = new ZipReader(new Uint8ArrayReader(new Uint8Array(data)));
    const entries = await zipReader.getEntries();
    /** @type {Map<string, Buffer>} */
    const archive = new Map();
    try {
        for (const entry of entries) {
            if (typeof entry.getData === 'undefined') { continue; }
            const blob = await entry.getData(new BlobWriter());
            archive.set(entry.filename, Buffer.from(await blob.arrayBuffer()));
        }
    } finally {
        await zipReader.close();
    }

    const source = `native-zip-test:${nextArchiveId++}`;
    archives.set(source, archive);
    return source;
}

/** */
export function installNativeZipStubs() {
    vi.stubGlobal('_nativeZipListEntries', (/** @type {string} */ source) => JSON.stringify([...getArchive(source).keys()]));
    vi.stubGlobal('_nativeZipReadEntryText', (/** @type {string} */ source, /** @type {string} */ entryName) => getEntry(source, entryName).toString('utf8'));
    vi.stubGlobal('_nativeZipReadEntryBase64', (/** @type {string} */ source, /** @type {string} */ entryName) => getEntry(source, entryName).toString('base64'));
    vi.stubGlobal('_nativeZipGetImageSize', () => JSON.stringify({width: 100, height: 100}));
}
