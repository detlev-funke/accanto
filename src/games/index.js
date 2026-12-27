// Spiele. Jedes Modul: { id, title, start(), play(state, player, move), moves(state, player) }.
// Spieler 0 beginnt. play liefert den neuen Zustand, null bei jedem unerlaubten Zug, und wirft nie: Züge kommen vom Gegenüber.
// live: Echtzeit, gespielt wird über core/match.js; die Züge melden nur das Ergebnis.
import ttt from './ttt.js';
import dame from './dame.js';
import chess from './chess.js';
import vier from './vier.js';
import ships from './ships.js';
import pong from './pong.js';

export const GAMES = { pong, chess, dame, vier, ships, ttt };
