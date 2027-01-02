// Games. Each module: { id, title, start(), play(state, player, move), moves(state, player) }.
// Player 0 starts. play returns the new state, null for any illegal move, and never throws: moves come from the opponent.
// free: no turns, moves cross each other (core/play.js, gather); due(state, player) says who is waited for, quiet(move, own) what nobody needs to hear of.
// live: real time, played through core/match.js; the moves only report the result.
import ttt from './ttt.js';
import dame from './dame.js';
import chess from './chess.js';
import vier from './vier.js';
import ships from './ships.js';
import pong from './pong.js';
import talk from './talk.js';

export const GAMES = { talk, pong, chess, dame, vier, ships, ttt };
