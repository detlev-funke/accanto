// Zugspiele. Jedes Modul: { id, title, start(), play(state, player, move), moves(state, player) }.
// Spieler 0 beginnt. play liefert den neuen Zustand, null bei jedem unerlaubten Zug, und wirft nie: Züge kommen vom Gegenüber.
import ttt from './ttt.js';
import dame from './dame.js';
import chess from './chess.js';
import ships from './ships.js';

export const GAMES = { ttt, dame, chess, ships };
