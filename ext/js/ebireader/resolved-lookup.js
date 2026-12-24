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

/**
 * Describes the match that a dictionary entry was found by.
 * @param {import('dictionary').DictionaryEntry|null} dictionaryEntry
 * @returns {import('ebireader-host-api').ResolvedLookup|null}
 */
export function getResolvedLookup(dictionaryEntry) {
    if (dictionaryEntry === null) { return null; }

    if (dictionaryEntry.type === 'kanji') {
        const {character} = dictionaryEntry;
        return character.length > 0 ? {sourceText: character, term: character, reading: ''} : null;
    }

    for (const {term, reading, sources} of dictionaryEntry.headwords) {
        const source = sources.find(({isPrimary}) => isPrimary);
        if (typeof source === 'undefined') { continue; }
        return source.originalText.length > 0 ? {sourceText: source.originalText, term, reading} : null;
    }

    return null;
}
