import "jquery-ui/dist/jquery-ui";
import "jquery-ui/themes/base/core.css";
import "jquery-ui/themes/base/button.css";
import "jquery-ui/themes/base/draggable.css";

// Hack to enable touch-punch for pointer device (e.g., Surface)
if ('onpointerenter' in window) {
  document["ontouchend"] = ((ev: TouchEvent) => void 0);
}

import "jquery-ui-touch-punch/jquery.ui.touch-punch";

import {Board, Piece, Result, isResult} from "./board";
import {Move, Normal, Drop, set_player_gote} from "./move";

// an AI that, given a board where it is to move (seen from the player), returns [depth, next board]
export interface Engine { search(b: Board): [number, Board]; }

// depth: the value of the board for the player (後手, human) to move
//   even (>= 2): the player loses in `depth` plies against perfect play
//   0          : the player has lost
//   odd        : the player wins in `depth` plies
//   -1         : draw (the master can keep it a draw)
//   -2         : the player has won
//   -3         : draw by repetition (千日手: the same position appeared 3 times)
type UIState = { board: Board, depth: number };

export class UI {
    // the current board and its depth
    ui_state: UIState;

    // (the previous state, player's (black) move, master's (white) move)*
    history: [UIState, Move, Move | null][];

    // a mutex to change the state
    locked: boolean;

    constructor(public ai: Engine, public gote: boolean) {
        set_player_gote(gote);
        $("#master-mark").text(gote ? "▲" : "△");
        $("#player-mark").text(gote ? "△" : "▲");
        $(".col-label").each((i, e) => { $(e).text(gote ? "CBA"[i] : "ABC"[i]); });
        $(".row-label").each((i, e) => { $(e).text(gote ? "" + (4 - i) : "" + (i + 1)); });
        $(gote ? "#play-gote" : "#play-sente").addClass("current-mode");
        this.ui_state = { board: Board.init(), depth: 78 };
        this.history = [];
        this.locked = false;

        $("span.piece").draggable({
            start: (event, ui) => { this.dragstart($(event.target) as JQuery<HTMLElement>); },
            stop: (event, ui) => { this.dragstop(); },
            revert: "invalid",
            revertDuration: 300,
            distance: 10, // a small wobble of a tap must not start a drag
            zIndex: 1000,
            scroll: false
        });
        $("div.cell").droppable({
            drop: (event, ui) => { this.drop(ui.draggable, $(event.target) as JQuery<HTMLElement>); },
        });

        this.setup_tap();

        $("button").button();
        $("button#undo").click((e) => this.undo_turn());
        $("button#about").click((e) => {
            $("#about-overlay").fadeIn("fast").off().click(() => {
                $("#about-overlay").fadeOut("fast");
            });
        });

        $(".piece").draggable("enable");
        this.dragstop();
        if (gote) {
            this.add_position(Board.init(), false);
            this.master_first_move();
        }
        else {
            this.add_position(Board.init(), true);
            this.leave();
        }
    }

    // positions so far (board + side to move), for 千日手 detection
    positions: string[] = [];

    position_key(b: Board, player_to_move: boolean): string {
        return b.hashstr() + (player_to_move ? "p" : "m");
    }

    // record a position; true if it has now appeared 3 times (千日手)
    add_position(b: Board, player_to_move: boolean): boolean {
        const k = this.position_key(b, player_to_move);
        this.positions.push(k);
        return this.positions.filter((x) => x === k).length >= 3;
    }

    // the master (先手) makes the first move
    master_first_move() {
        if (!this.enter()) return;
        let b = Board.init();
        let [depth, nb] = this.ai.search(b);
        let nmove = Move.detect_move(b, nb);
        this.add_position(nb, true);
        setTimeout(() => {
            this.do_move(nmove);
            $("span.piece").delay(300).promise().done(() => {
                this.leave({ board: nb, depth: depth === -1 ? -1 : depth - 1 });
            });
        }, 300);
    }

    // check if the player's move ends the game with the player's win
    player_won_p(b: Board): boolean {
        if (b.opponent_dead_p()) return true; // the master's lion is captured
        let r = b.reverse().normalize().next_boards();
        return r === Result.Lose; // "try" succeeded
    }

    // evaluate a board after the player's move: [depth for the master, master's next board]
    evaluate(b: Board): [number, Board | null] {
        if (this.player_won_p(b)) return [0, null];
        return this.ai.search(b);
    }

    // rotate the board view by 180 degrees (toggle)
    flipped = false;
    flip(force: boolean = false): boolean {
        if (this.locked && !force) return false;
        this.unselect();
        this.flipped = !this.flipped;
        const swap = (a: HTMLElement, b: HTMLElement) => {
            const pa = a.parentNode!, pb = b.parentNode!;
            pa.appendChild(b);
            pb.appendChild(a);
        };
        // cells: (x, y) <-> (2 - x, 3 - y)
        for (let y = 0; y < 2; y++) {
            for (let x = 0; x < 3; x++) {
                swap(this.get_cell(x, y)[0], this.get_cell(2 - x, 3 - y)[0]);
            }
        }
        // hands: master i <-> player i
        for (let i = 0; i < 8; i++) swap(this.get_hand(false, i)[0], this.get_hand(true, i)[0]);
        // labels
        for (const sel of [".col-label", ".row-label"]) {
            const ts = $(sel).map((i, e) => $(e).text()).get().reverse();
            $(sel).each((i, e) => { $(e).text(ts[i]); });
        }
        // names
        const names = $("#board-box p.name");
        const table = $("#board-box table");
        if (this.flipped) { names.filter(".player-text").insertBefore(table); names.filter(".master-text").insertAfter(table); }
        else { names.filter(".master-text").insertBefore(table); names.filter(".player-text").insertAfter(table); }
        $("#board-box").toggleClass("flipped", this.flipped);
        $("#flip").toggleClass("current-mode", this.flipped);
        return true;
    }

    // (for testing) play a move that keeps a draw, if any; returns true if played
    debug_play_draw(): boolean {
        for (let m of Move.player_moves(this.ui_state.board)) {
            if (this.evaluate(m.new_board)[0] === -1) { this.do_turn(m, undefined as any); return true; }
        }
        return false;
    }

    // (for testing) play the best move for the player
    debug_play_best(): void {
        let best: Move | null = null;
        let best_score = -1e9;
        for (let m of Move.player_moves(this.ui_state.board)) {
            let d = this.evaluate(m.new_board)[0];
            let sc = d === 0 ? 1e6 : d === -1 ? 0 : d % 2 === 0 ? 1e5 - d : d;
            if (sc > best_score) { best_score = sc; best = m; }
        }
        if (best) this.do_turn(best, undefined as any);
    }

    game_over_p(): boolean {
        let d = this.ui_state.depth;
        return d === 0 || d === -2 || d === -3;
    }


    // Helpers for manipulating DOMs

    // returns a div element of the cell (x, y)
    get_cell(x: number, y: number): JQuery {
        return $("div[data-x=" + x + "][data-y=" + y + "]");
    }

    // returns a div element of the cell (x, y) and a span element of the
    // piece at the cell
    get_cell_piece(x: number, y: number): [JQuery, JQuery] {
        let cell = this.get_cell(x, y);
        let piece = cell.children();
        if (piece.length === 1) throw new Error("not found");
        return [cell, piece.last()];
    }

    // lookups the position by a div element of a cell
    get_position_from_cell(cell: JQuery): [number, number] {
        return [cell.data("x"), cell.data("y")];
    }

    // returns i-th piece in hand of the player or master
    get_hand(player: boolean, i: number) {
        return $("#" + (player ? "player" : "master") + i);
    }

    // returns an empty hand cell of the player or master
    get_empty_hand(player: boolean): JQuery | never {
        for (let i = 0; i < 6; i++) {
            let hand = this.get_hand(player, i);
            if (hand.children().length === 0) return hand;
        }
        throw new Error("not found");
    }

    // returns a hand cell at that a given piece p is
    get_hand_piece(p: Piece): [JQuery, JQuery] | never {
        for (let i = 0; i < 6; i++) {
            let hand = this.get_hand(Piece.mine_p(p), i);
            let piece = hand.children().first();
            if (piece.length === 0) continue;
            let p2 = Piece.kind(p);
            if (p2 === Piece.Hen) p2 = Piece.Chick;
            let pp = this.get_piece_id_from_piece(piece);
            if (p2 === pp) return [hand, piece];
        }
        throw new Error("not found");
    }

    // lookups a number of piece by a span element of a piece
    get_piece_id_from_piece(piece: JQuery): Piece {
        let p = piece.data("p");
        if (piece.hasClass("promoted")) p = Piece.Hen;
        return p;
    }


    // Event handlers

    // tap to select a piece, then tap a cell to move it (flick/drag also works)
    selected: JQuery | null = null;

    setup_tap() {
        let down: { x: number, y: number, id: number } | null = null;
        const board = $("#board-box")[0];
        board.addEventListener("pointerdown", (e: PointerEvent) => {
            if (!e.isPrimary) return;
            down = { x: e.clientX, y: e.clientY, id: e.pointerId };
        });
        board.addEventListener("pointercancel", () => { down = null; });
        board.addEventListener("pointerup", (e: PointerEvent) => {
            const d = down;
            down = null;
            if (!d || d.id !== e.pointerId) return;
            if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 10) return; // that was a drag
            this.tap(document.elementFromPoint(e.clientX, e.clientY) || (e.target as Element));
        });
    }

    tap(target: Element) {
        if (this.locked || this.game_over_p()) { this.unselect(); return; }
        const piece = $(target).closest("span.piece");
        const cell = $(target).closest("div.cell");
        const selected = this.selected;
        if (selected && cell.hasClass("possible")) {
            // the second tap: move the selected piece there
            this.unselect();
            this.drop(selected, cell);
            return;
        }
        if (piece.length && piece.hasClass("player") && !piece.hasClass("ui-draggable-dragging")) {
            this.unselect();
            if (selected && selected[0] === piece[0]) return; // tap the same piece again: cancel
            this.selected = piece;
            piece.addClass("selected");
            piece.parent().addClass("selected-place");
            this.show_moves(piece);
            return;
        }
        this.unselect();
    }

    unselect() {
        if (!this.selected) return;
        this.selected.removeClass("selected");
        $(".selected-place").removeClass("selected-place");
        this.selected = null;
        this.dragstop();
    }

    dragstart(piece: JQuery) {
        this.unselect();
        this.show_moves(piece);
    }

    // highlight the cells where a piece can move, with hints
    show_moves(piece: JQuery) {
        if (piece.hasClass("master")) return;
        if (this.game_over_p()) return;
        // show droppable cells
        this.query_move(piece, {}, (move) => {
            let cell = this.get_cell(move.nx, move.ny);
            cell.droppable("enable");
            cell.addClass("possible");
            let depth = this.evaluate(move.new_board)[0];
            let t: string;
            if (depth === 0) t = "勝";                          // wins right now
            else if (depth === -1) t = "分";                    // draw
            else if (depth % 2 === 0) t = "勝" + (depth - 1);   // master loses: the player wins
            else t = "" + (depth - 1);                          // master wins
            cell.children().first().text(t);
        });
    }

    dragstop() {
        // make all cells undroppable
        $("div.cell").droppable("disable");
        $("div.cell").removeClass("possible");
        $("span.hint").text("");
    }

    drop(piece: JQuery, new_cell: JQuery) { // mouse drop
        let [nx, ny] = this.get_position_from_cell(new_cell);
        // identify and execute a move corresponding to the drop
        this.query_move(piece, { nx: nx, ny: ny }, (move) => {
            this.do_turn(move, piece);
        });
        this.dragstop();
    }

    // execute the player's turn, decide and execute the master's turn
    do_turn(move: Move, piece: JQuery) {
        if (!this.enter()) return;
        let [depth, nnb] = this.evaluate(move.new_board);
        if (nnb && this.add_position(move.new_board, false)) {
            // 千日手 after the player's move
            this.history.push([this.ui_state, move, null]);
            this.do_move(move, piece);
            $("span.piece").delay(300).promise().done(() => {
                this.leave({ board: move.new_board, depth: -3 });
            });
            return;
        }
        if (!nnb) {
            // the player won
            this.history.push([this.ui_state, move, null]);
            this.do_move(move, piece);
            $("span.piece").delay(300).promise().done(() => {
                this.leave({ board: move.new_board, depth: -2 });
            });
            return;
        }
        let nmove = Move.detect_move(move.new_board, nnb);
        this.history.push([this.ui_state, move, nmove]);
        const repeated = this.add_position(nnb, true);

        this.do_move(move, piece);
        $("span.piece").delay(300).promise().done(() => {
            this.do_move(nmove);
            this.leave({ board: nmove.new_board, depth: repeated ? -3 : depth === -1 ? -1 : depth - 1 }); // -1: draw stays a draw
        });
    }

    // revoke the previous two turns (master's and player's)
    undo_turn() {
        if (!this.enter()) return;
        let prev = this.history.pop();
        if (!prev) return this.leave();
        let [prev_state, move, nmove] = prev;
        // forget the positions recorded by this turn
        const n = nmove ? 2 : (prev_state.depth !== -2 && this.positions.length > 0 && this.ui_state.depth === -3 ? 1 : 0);
        for (let i = 0; i < n; i++) this.positions.pop();

        if (nmove) this.undo_move(nmove);
        $("span.piece").promise().done(() => {
            this.undo_move(move);
            this.leave(prev_state);
        });
    }

    // find a possible move that satisfies a given query
    query_move(piece: JQuery, query: any, cb: (move: Move) => void) {
        let cell = piece.parent();
        if (cell.hasClass("cell")) {
            // normal move
            let [x, y] = this.get_position_from_cell(cell);
            query.x = x;
            query.y = y;
        }
        else {
            // drop
            query.p = this.get_piece_id_from_piece(piece) ;
        }
        for (let move of Move.player_moves(this.ui_state.board)) {
            if (move.match_p(query)) cb(move);
        }
    }

    // start changing the state
    enter(): boolean {
        if (this.locked) return false;
        this.locked = true;
        this.unselect();
        $("span#msg").text("計算中……");
        $("span.piece").draggable("disable");
        $("p#dead-msg").hide();
        $("span#master").addClass("thinking");
        return true;
    }

    // stop changing the state
    leave(s: UIState | undefined = undefined) {
        if (s) this.ui_state = s;
        let d = this.ui_state.depth;
        $("span#player").removeClass();
        $("#player").removeClass("dying");
        $("span#about-image").removeClass("dead");
        if (d === -3 || d === -2 || d === -1 || d % 2 === 1) {
            $("span#player").addClass("level1");
        }
        else if (d >= 70) $("span#player").addClass("level1");
        else if (d >= 40) $("span#player").addClass("level2");
        else if (d >= 20) $("span#player").addClass("level3");
        else if (d >= 10) $("span#player").addClass("level4");
        else if (d >=  2) $("span#player").addClass("level5");
        else if (d === 0) $("span#player").addClass("level6");
        if (d === 0 || d === -2) {
            let s: string;
            let who: string;
            if (d === 0) {
                s = this.ui_state.board.dead_p() ? "ライオン取られた" : "トライされた";
                who = "どうぶつ将棋永世名人";
                $("span#about-image").addClass("dead");
            }
            else {
                s = this.ui_state.board.opponent_dead_p() ? "ライオンを取った！" : "トライ成功！";
                who = "あなた";
            }
            $("span#msg").text(s);
            $("p#dead-msg").text("まで" + $("#record").children().length + "手にて " + who + " の勝ち").show();
        }
        else if (d === -3) {
            $("span#msg").text("千日手で引き分け");
            $("p#dead-msg").text("まで" + $("#record").children().length + "手にて 千日手（同じ局面が3回）で引き分け").show();
        }
        else if (d === -1) {
            $("span#msg").text("引き分けコース（同じ局面3回で千日手）");
        }
        else if (d % 2 === 1) {
            $("span#msg").text("勝ちまであと" + d + "手");
        }
        else {
            $("span#msg").text("あと" + d + "手");
            if (d <= 10) $("#player").addClass("dying");
        }
        $("span.piece").draggable("enable");
        $("span#master").removeClass("thinking");
        this.locked = false;
    }

    // move a span element of a piece with animation
    animate_piece(piece: JQuery, old_place: JQuery, new_place: JQuery, fast: boolean) {
        new_place.append(piece);
        let { left: old_off_x  , top: old_off_y   } = old_place.offset()!;
        let { left: new_off_x  , top: new_off_y   } = new_place.offset()!;
        let { left: piece_off_x, top: piece_off_y } = piece.offset()!;
        let size = "" + (new_place.hasClass("hand") ? 0.5 : 1.0) + "em";
        piece.offset({
            left: piece_off_x - new_off_x + old_off_x,
            top : piece_off_y - new_off_y + old_off_y
        }).animate({ left: 0, top: 0, fontSize: size }, fast ? 200 : 300);
    }

    // perform a move forward
    do_move(move: Move, piece: JQuery | undefined = undefined) {
        let new_cell = this.get_cell(move.nx, move.ny);
        $("div.cell").removeClass("last-move");
        new_cell.addClass("last-move");
        if (move instanceof Normal) {
            if (move.captured_piece() !== Piece.Empty) {
                // move a captured piece into hand
                let [new_cell, piece] = this.get_cell_piece(move.nx, move.ny);
                let hand = this.get_empty_hand(piece.hasClass("master"));
                this.animate_piece(piece, new_cell, hand, false);

                // a captured piece becomes the opponent's, promotion is revoked
                piece.toggleClass("master");
                piece.toggleClass("player");
                piece.removeClass("promoted");
            }

            // move a piece
            let [old_cell, piece] = this.get_cell_piece(move.x, move.y);
            if (move.promotion_p()) piece.addClass("promoted");
            this.animate_piece(piece, old_cell, new_cell, false);
        }
        else {
            // drop a piece
            let [hand, piece_] = piece ? [piece.parent(), piece] : this.get_hand_piece(move.p);
            this.animate_piece(piece_, hand, new_cell, false);
        }

        // add a entry to the record
        let s1 = move.toString();
        let s2 = $("ol#record").children().last().text();
        if (s1.substring(1, 3) === s2.substring(1, 3))
            s1 = s1[0] + "同" + s1.substr(3);
        $("ol#record").append($("<li>").addClass(piece ? "player-text" : "master-text").text(s1));
    }

    // perform a move backward
    undo_move(move: Move) {
        let [new_cell, piece] = this.get_cell_piece(move.nx, move.ny);
        if (move instanceof Normal) {
            // undo a move of a piece
            let old_cell = this.get_cell(move.x, move.y);
            if (move.promotion_p()) piece.removeClass("promoted");
            this.animate_piece(piece, new_cell, old_cell, true);

            let p = move.captured_piece();
            if (p !== Piece.Empty) {
                // move a captured piece back
                let [hand, piece] = this.get_hand_piece(Piece.opponent[p]);
                this.animate_piece(piece, hand, new_cell, true);

                // a captured piece becomes the opponent's, promoted back if needed
                piece.toggleClass("master");
                piece.toggleClass("player");
                if (Piece.kind(p) === Piece.Hen) piece.addClass("promoted");
            }
        }
        else {
            // undo a drop
            let hand = this.get_empty_hand(piece.hasClass("player"));
            this.animate_piece(piece, new_cell, hand, true);
        }

        // remove a record entry
        $("ol#record").children().last().detach();
    }
}

// テストしたい手順
//   にわとりになる
//   トライで負ける
//   にわとり取られる
//   持ち駒が 6 個になる
