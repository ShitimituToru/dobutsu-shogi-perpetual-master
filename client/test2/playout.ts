import {Board, Result, isResult} from "../src/board";
import {AI} from "../src/ai";
import {Move} from "../src/move";
import * as fs from "fs";
import * as zlib from "zlib";
const dir = process.argv[2];
const meta = JSON.parse(fs.readFileSync(dir + "/meta.json", "utf8"));
function png(buf: Buffer): Uint8Array {
    let pos = 8, w = 0, h = 0; const idat: Buffer[] = [];
    while (pos < buf.length) {
        const len = buf.readUInt32BE(pos), type = buf.toString("latin1", pos + 4, pos + 8);
        if (type === "IHDR") { w = buf.readUInt32BE(pos + 8); h = buf.readUInt32BE(pos + 12); }
        else if (type === "IDAT") idat.push(buf.subarray(pos + 8, pos + 8 + len));
        else if (type === "IEND") break;
        pos += 12 + len;
    }
    const raw = zlib.inflateSync(Buffer.concat(idat)); const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) { if (raw[y * (w + 1)] !== 0) throw new Error("filter"); out.set(raw.subarray(y * (w + 1) + 1, (y + 1) * (w + 1)), y * w); }
    return out;
}
const rd = (n: string) => { const pl = meta.planes[n]; const out = new Uint8Array(pl.length); let o = 0;
    for (const f of pl.files) { const d = png(fs.readFileSync(dir + "/" + f)); const k = Math.min(d.length, pl.length - o); out.set(d.subarray(0, k), o); o += k; } return out; };
const ai = new AI({ primes: meta.primes, assign: rd("assign"), cls: rd("cls"), idx: rd("idx") });
function won(b: Board) { return b.opponent_dead_p() || b.reverse().normalize().next_boards() === Result.Lose; }
let rng = 12345; const rand = (n: number) => { rng = (rng * 1103515245 + 12345) % 2147483648; return rng % n; };
const games = +process.argv[3];
let stats: any = { aiwin: 0, humanwin: 0, long: 0, errors: 0 };
for (let g = 0; g < games; g++) {
    let b = Board.init();
    let [d, nb] = ai.search(b);
    let prev = d;
    // probability that the human plays the "best" move (approximated with the AI eval)
    const skill = [0, 0.5, 0.9, 0.99, 1][g % 5];
    for (let ply = 0; ply < 400; ply++) {
        b = nb; // human to move
        if (b.dead_p() || b.next_boards() === Result.Lose) { stats.aiwin++; if (prev % 2 !== 1) { stats.errors++; console.log("AI won from non-win", prev); } break; }
        const moves = Move.player_moves(b);
        // evaluate each human move
        const ev = moves.map(m => won(m.new_board) ? [0, null] as [number, any] : ai.search(m.new_board));
        let pick = rand(moves.length);
        if (rand(1000) < skill * 1000) {
            // choose best for human: immediate win > AI-losing fastest > draw > AI-win slowest
            let bestScore = -1e9;
            ev.forEach(([dd], i) => { const sc = dd === 0 ? 1e6 : dd === -1 ? 0 : dd % 2 === 0 ? 1e5 - dd : dd; if (sc > bestScore) { bestScore = sc; pick = i; } });
        }
        const [dd, nnb] = ev[pick];
        // consistency: after AI won-position (prev odd), AI must still win in <= prev-2
        if (prev % 2 === 1 && prev > 0) { if (!(dd % 2 === 1 && dd <= prev - 2)) { stats.errors++; console.log("win broken", prev, dd); break; } }
        // after AI losing (even), the best human move keeps prev-2
        if (prev > 0 && prev % 2 === 0) {
            const bestLose = Math.min(...ev.map(([x]) => x === 0 ? 0 : (x > 0 && x % 2 === 0) ? x : 1e9));
            if (bestLose !== prev - 2 && !(prev === 2 && bestLose === 0)) { stats.errors++; console.log("lose broken", prev, bestLose); break; }
        }
        if (prev === -1) { if (!(dd === -1 || dd % 2 === 1)) { stats.errors++; console.log("draw broken", dd); break; } }
        if (dd === 0) { stats.humanwin++; if (skill === 1) { stats.perfect = (stats.perfect||0)+1; stats.plies = ply; } if (prev % 2 === 1) { stats.errors++; console.log("human won vs AI win"); } break; }
        nb = nnb; prev = dd;
        if (ply === 399) stats.long++;
    }
}
console.log(JSON.stringify(stats));
