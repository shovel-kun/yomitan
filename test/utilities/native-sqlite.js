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

import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {vi} from 'vitest';
import {parseJson} from '../../dev/json.js';

const NATIVE_SQLITE_ERROR_PREFIX = '__NATIVE_SQLITE_ERROR__:';

/** @type {Map<number, {name: string, path: string}>} */
const handles = new Map();
/** @type {Map<string, string>} */
const databasePaths = new Map();
/** @type {string|null} */
let databaseDirectory = null;
let nextHandle = 1;

/**
 * @param {unknown} value
 * @returns {string}
 */
function toSqlLiteral(value) {
    switch (typeof value) {
        case 'number':
            return Number.isFinite(value) ? String(value) : 'NULL';
        case 'boolean':
            return value ? '1' : '0';
        case 'string':
            return `'${value.replaceAll("'", "''")}'`;
        default:
            return value === null || typeof value === 'undefined' ? 'NULL' : toSqlLiteral(JSON.stringify(value));
    }
}

/**
 * @param {string} sql
 * @param {unknown[]} params
 * @returns {string}
 */
function bindParams(sql, params) {
    let index = 0;
    return sql.replaceAll('?', () => toSqlLiteral(params[index++]));
}

/**
 * @param {number} handle
 * @returns {string}
 * @throws {Error}
 */
function getDatabasePath(handle) {
    const database = handles.get(handle);
    if (typeof database === 'undefined') {
        throw new Error(`Unknown SQLite handle: ${handle}`);
    }
    return database.path;
}

/**
 * @param {number} handle
 * @param {string} sql
 * @param {string|undefined} paramsJson
 * @param {boolean} json
 * @returns {string}
 */
function runSqlite(handle, sql, paramsJson, json) {
    try {
        const params = typeof paramsJson === 'string' ? /** @type {unknown[]} */ (parseJson(paramsJson)) : [];
        const boundSql = bindParams(sql, params);
        const args = json ? ['-json', getDatabasePath(handle), boundSql] : [getDatabasePath(handle), boundSql];
        return execFileSync('sqlite3', args, {encoding: 'utf8'});
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return `${NATIVE_SQLITE_ERROR_PREFIX} ${message}`;
    }
}

/** */
export function installNativeSqliteStubs() {
    if (databaseDirectory !== null) {
        rmSync(databaseDirectory, {recursive: true, force: true});
    }
    databaseDirectory = mkdtempSync(join(tmpdir(), 'yomitan-sqlite-test-'));
    handles.clear();
    databasePaths.clear();
    nextHandle = 1;

    vi.stubGlobal('_nativeSqliteOpen', (/** @type {string} */ name) => {
        const path = databasePaths.get(name) ?? join(/** @type {string} */ (databaseDirectory), `${name}.sqlite3`);
        databasePaths.set(name, path);
        const handle = nextHandle++;
        handles.set(handle, {name, path});
        return handle;
    });
    vi.stubGlobal('_nativeSqliteClose', (/** @type {number} */ handle) => {
        handles.delete(handle);
    });
    vi.stubGlobal('_nativeSqliteExecute', (/** @type {number} */ handle, /** @type {string} */ sql, /** @type {string|undefined} */ paramsJson) => {
        const output = runSqlite(handle, sql, paramsJson, true);
        if (output.startsWith(NATIVE_SQLITE_ERROR_PREFIX)) { return output; }
        const rows = output.trim().length > 0 ? /** @type {unknown[]} */ (parseJson(output)) : [];
        return JSON.stringify({rows});
    });
    vi.stubGlobal('_nativeSqliteExecuteRaw', (/** @type {number} */ handle, /** @type {string} */ sql, /** @type {string|undefined} */ paramsJson) => {
        const output = runSqlite(handle, sql, paramsJson, false);
        return output.startsWith(NATIVE_SQLITE_ERROR_PREFIX) ? output : null;
    });
    vi.stubGlobal('_nativeSqliteDeleteDatabase', (/** @type {string} */ name) => {
        const path = databasePaths.get(name);
        if (typeof path === 'undefined') { return true; }
        rmSync(path, {force: true});
        databasePaths.delete(name);
        return true;
    });
}
