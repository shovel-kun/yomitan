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

// @vitest-environment jsdom

import {expect, test} from 'vitest';
import {DisplayHistory} from '../ext/js/display/display-history.js';

test('a lookup that arrives while the display is starting keeps its state', () => {
    history.replaceState(null, '');
    const displayHistory = new DisplayHistory(true, false);

    const state = {documentTitle: 'Manga - Chapter 1', url: 'https://example.com/1'};
    history.replaceState({id: null, state}, '');
    window.dispatchEvent(new PopStateEvent('popstate'));
    displayHistory.prepare();

    expect(displayHistory.state).toStrictEqual(state);
});
